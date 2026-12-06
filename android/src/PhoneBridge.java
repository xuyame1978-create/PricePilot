package cn.pricepilot.workbench;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

public final class PhoneBridge {
    private static final int LEDGER_LIMIT = 16 * 1024 * 1024;
    private static final String ALIAS = "PricePilot.OpenAI.v1";
    private final File directory;
    private final WebView web;
    private final ExecutorService workers = Executors.newFixedThreadPool(4);
    private volatile boolean closed;

    PhoneBridge(Context context, WebView web) {
        this.directory = context.getFilesDir();
        this.web = web;
    }
    void close() { closed = true; workers.shutdown(); }
    @JavascriptInterface public void post(int id, String action, String json) {
        if (closed) return;
        workers.execute(() -> {
            JSONArray reply = new JSONArray().put(id);
            try {
                JSONObject input = new JSONObject(json);
                Object result = dispatch(action, input);
                reply.put(JSONObject.NULL).put(result);
            } catch (Exception e) {
                String message = e.getMessage();
                reply.put(message == null ? "操作未完成，请重试。" : message).put(JSONObject.NULL);
            }
            if (!closed) web.post(() -> {
                if (!closed) web.evaluateJavascript("window.pricePilotReply.apply(null," + reply + ")", null);
            });
        });
    }
    private Object dispatch(String action, JSONObject input) throws Exception {
        switch (action) {
            case "shared-status": {
                SharedLedger peer=peer();
                return new JSONObject().put("paired",peer!=null).put("address",peer==null?"":peer.address);
            }
            case "shared-join": {
                String link=input.getString("link").trim();
                SharedLedger peer=new SharedLedger(link);
                peer.call("/revision","GET",null);
                write("shared-peer.json",new JSONObject().put("secret",protect(link)));return true;
            }
            case "shared-leave": write("shared-peer.json",new JSONObject());return true;
            case "shared-revision": case "shared-sale": case "readWorkspace": case "saveWorkspace": {
                SharedLedger peer=peer();
                if(peer!=null){
                    String route=action.equals("shared-revision")?"/revision":action.equals("shared-sale")?"/sale":"/ledger";
                    String method=action.equals("shared-sale")?"POST":action.equals("saveWorkspace")?"PUT":"GET";
                    return peer.call(route,method,method.equals("GET")?null:input).put("paired",true);
                }
                if(action.equals("shared-sale"))throw new IOException("请先连接电脑账本。");
                if(action.equals("saveWorkspace"))return save(input);
                return read("workspace.json",emptyWorkspace());
            }
            case "readModel": return read("model.json", new JSONObject().put("provider", "").put("model", ""));
            case "writeModel": write("model.json", input); return true;
            case "readComparison": return read("comparison-api.json", new JSONObject());
            case "writeComparison": write("comparison-api.json", input); return true;
            case "comparisonRequest":
                try { return network(action, input); }
                catch (IOException e) { throw new IOException("无法读取比价接口，请核对网络、接口地址与响应大小。"); }
            case "protect": return protect(input.getString("key"));
            case "unprotect": return unprotect(input.getString("secret"));
            case "signRetail": {
                String key = unprotect(input.getString("secret"));
                byte[] hash = java.security.MessageDigest.getInstance("MD5").digest(
                    (key + input.getString("text") + key).getBytes(StandardCharsets.UTF_8));
                StringBuilder hex = new StringBuilder();
                for (byte b : hash) hex.append(String.format(java.util.Locale.ROOT, "%02X", b & 255));
                return hex.toString();
            }
            case "search": case "openai": case "ollama":
                try { return network(action, input); }
                catch (IOException e) {
                    throw new IOException(action.equals("ollama") ? "无法连接这台手机的 Ollama，请确认本机服务已启动。" :
                        "无法连接" + (action.equals("openai") ? " OpenAI" : "报价搜索服务") + "，请检查手机网络并重试。");
                }
            default: throw new IllegalArgumentException("无法识别手机工作台请求。");
        }
    }
    private JSONObject emptyWorkspace() throws JSONException {
        return new JSONObject().put("rev", 0).put("data", JSONObject.NULL);
    }
    private SharedLedger peer() throws Exception {
        String secret=read("shared-peer.json",new JSONObject()).optString("secret");
        return secret.isEmpty()?null:new SharedLedger(unprotect(secret));
    }
    private synchronized JSONObject read(String name, JSONObject fallback) throws Exception {
        AtomicFile file = new AtomicFile(new File(directory, name));
        try { return new JSONObject(new String(file.readFully(), StandardCharsets.UTF_8)); }
        catch (FileNotFoundException e) { return fallback; }
    }
    private synchronized void write(String name, JSONObject value) throws IOException {
        byte[] bytes = value.toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length > LEDGER_LIMIT) throw new IOException("手机记录已达到容量上限。");
        AtomicFile file = new AtomicFile(new File(directory, name));
        FileOutputStream out = file.startWrite();
        try { out.write(bytes); file.finishWrite(out); }
        catch (IOException e) { file.failWrite(out); throw e; }
    }
    private synchronized JSONObject save(JSONObject input) throws Exception {
        JSONObject data = input.getJSONObject("data");
        if (!data.has("profile") || data.optJSONArray("products") == null) throw new IOException("工作台数据不完整。");
        int rev = read("workspace.json", emptyWorkspace()).getInt("rev");
        if (rev != input.getInt("rev")) throw new IOException("记录已更新，请重新载入再操作。");
        write("workspace.json", new JSONObject().put("rev", rev + 1).put("data", data));
        return new JSONObject().put("rev", rev + 1);
    }
    private synchronized SecretKey secretKey(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey)store.getKey(ALIAS, null);
        if (!create) throw new IOException("手机密钥不可用，请重新输入 API Key。");
        KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
    private String protect(String value) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, secretKey(true));
        return Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + "." +
            Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
    }
    private String unprotect(String secret) throws Exception {
        String[] parts = secret.split("[.]", 2);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, secretKey(false), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.DEFAULT)));
        return new String(cipher.doFinal(Base64.decode(parts[1], Base64.DEFAULT)), StandardCharsets.UTF_8);
    }
    private JSONObject network(String action, JSONObject input) throws Exception {
        boolean search = "search".equals(action);
        boolean comparing = "comparisonRequest".equals(action);
        String comparisonKey = "";
        String url;
        if (search) url = "https://mcp.exa.ai/mcp";
        else if (comparing) {
            url = input.getString("url");
            URL target = new URL(url);
            if (!"https".equals(target.getProtocol()) &&
                !("http".equals(target.getProtocol()) && "127.0.0.1".equals(target.getHost())))
                throw new IOException("请使用 HTTPS 或本机回环地址。");
            if (!input.optString("secret").isEmpty()) comparisonKey = unprotect(input.getString("secret"));
            if ("query".equals(input.optString("auth"))) url = android.net.Uri.parse(url).buildUpon()
                .appendQueryParameter(input.getString("header"),comparisonKey).build().toString();
        }
        else if ("openai".equals(action)) {
            String route = input.getString("route");
            if (!route.equals("models") && !route.equals("responses")) throw new IOException("模型接口有误。");
            url = "https://api.openai.com/v1/" + route;
        } else {
            url = input.getString("url");
            if (!url.equals("http://127.0.0.1:11434/api/tags") && !url.equals("http://127.0.0.1:11434/api/chat"))
                throw new IOException("本机模型地址有误。");
        }
        HttpURLConnection connection = (HttpURLConnection)new URL(url).openConnection();
        try {
            String body = input.isNull("body") ? null : input.get("body").toString();
            connection.setRequestMethod(body == null ? (search ? "DELETE" : "GET") : "POST");
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(comparing ? Math.min(30000, Math.max(1000, input.optInt("timeout",20000))) : search ? 20000 : 100000);
            connection.setRequestProperty("Accept", search ? "application/json, text/event-stream" :
                comparing && "html".equals(input.optString("format")) ? "text/html" : "application/json");
            if (search) {
                if (!input.optString("session").isEmpty()) connection.setRequestProperty("Mcp-Session-Id", input.getString("session"));
                if (!input.optString("version").isEmpty()) connection.setRequestProperty("MCP-Protocol-Version", input.getString("version"));
            } else if ("openai".equals(action)) connection.setRequestProperty("Authorization", "Bearer " + input.getString("key"));
            else if (comparing && !comparisonKey.isEmpty() && !"query".equals(input.optString("auth"))) {
                connection.setRequestProperty(input.getString("header"),
                    ("bearer".equals(input.optString("auth")) ? "Bearer " : "") + comparisonKey);
            }
            if (body != null) {
                connection.setRequestProperty("Content-Type", comparing && "form".equals(input.optString("format"))
                    ? "application/x-www-form-urlencoded" : "application/json");
                connection.setDoOutput(true);
                try (OutputStream out = connection.getOutputStream()) { out.write(body.getBytes(StandardCharsets.UTF_8)); }
            }
            int status = connection.getResponseCode();
            try (InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream()) {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int count, limit = (search || comparing ? 2 : 4) * 1024 * 1024;
                while (stream != null && (count = stream.read(buf)) != -1) {
                    if (bytes.size() + count > limit) throw new IOException("响应过大。");
                    bytes.write(buf, 0, count);
                }
                String session = connection.getHeaderField("mcp-session-id");
                return new JSONObject().put("status", status).put("raw", bytes.toString("UTF-8"))
                    .put("type", connection.getContentType() == null ? "" : connection.getContentType())
                    .put("session", session == null ? "" : session);
            }
        } finally { connection.disconnect(); }
    }
}
