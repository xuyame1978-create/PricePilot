package cn.pricepilot.workbench;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import javax.net.ssl.*;
import org.json.JSONObject;
import android.util.Base64;

final class SharedLedger {
    final String address, pin, token;
    SharedLedger(String link) throws Exception {
        URI uri = new URI(link.trim());
        String host = uri.getHost();
        String[] keys = uri.getFragment() == null ? new String[0] : uri.getFragment().split("\\.", -1);
        if (!"https".equals(uri.getScheme()) || host == null || !host.matches("[0-9]+(\\.[0-9]+){3}") ||
            uri.getPort() < 1 || uri.getPort() > 65535 || uri.getUserInfo()!=null || uri.getQuery()!=null ||
            !"/".equals(uri.getPath()) || keys.length != 2 || !keys[0].matches("[a-zA-Z0-9_-]{43}") ||
            !keys[1].matches("[a-zA-Z0-9_-]{24}")) throw new IOException("请粘贴电脑显示的完整配对地址。");
        InetAddress ip=InetAddress.getByName(host);
        if (!(ip.isSiteLocalAddress() || ip.isLoopbackAddress() || ip.isLinkLocalAddress()))
            throw new IOException("请连接同一局域网内的电脑。");
        address="https://"+host+":"+uri.getPort();pin=keys[0];token=keys[1];
    }
    JSONObject call(String route,String method,JSONObject body) throws Exception {
        final byte[] fingerprint=Base64.decode(pin,Base64.URL_SAFE|Base64.NO_PADDING|Base64.NO_WRAP);
        X509TrustManager trust=new X509TrustManager(){
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
            public void checkClientTrusted(X509Certificate[] chain,String auth) throws CertificateException {throw new CertificateException();}
            public void checkServerTrusted(X509Certificate[] chain,String auth) throws CertificateException {
                try{
                    if(chain==null||chain.length==0 || !MessageDigest.isEqual(fingerprint,MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded())))
                        throw new CertificateException("电脑证书与配对信息不符。");
                    chain[0].checkValidity();
                }catch(java.security.NoSuchAlgorithmException e){throw new CertificateException(e);}
            }
        };
        SSLContext tls=SSLContext.getInstance("TLS");tls.init(null,new TrustManager[]{trust},null);
        URL url=new URL(address+route);
        HttpsURLConnection conn=(HttpsURLConnection)url.openConnection(Proxy.NO_PROXY);
        try {
            conn.setSSLSocketFactory(tls.getSocketFactory());
            // The pinned certificate identifies this installation even when its private IP changes.
            conn.setHostnameVerifier((hostname,session)->hostname.equals(url.getHost()));
            conn.setInstanceFollowRedirects(false);conn.setConnectTimeout(4500);conn.setReadTimeout(12000);
            conn.setRequestMethod(method);conn.setRequestProperty("Authorization","Bearer "+token);
            if(body!=null){
                byte[] data=body.toString().getBytes(StandardCharsets.UTF_8);
                conn.setDoOutput(true);conn.setRequestProperty("Content-Type","application/json");conn.setFixedLengthStreamingMode(data.length);
                try(OutputStream out=conn.getOutputStream()){out.write(data);}
            }
            int status=conn.getResponseCode();
            try(InputStream in=status==200?conn.getInputStream():conn.getErrorStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                if(in==null)throw new IOException("电脑共享服务未响应。");
                byte[] buffer=new byte[8192];int size;
                while((size=in.read(buffer))!=-1){if(out.size()+size>17*1024*1024)throw new IOException("共享账本过大。");out.write(buffer,0,size);}
                JSONObject result=new JSONObject(out.toString("UTF-8"));
                if(status!=200)throw new IOException(result.optString("error","共享请求失败。"));return result;
            }
        }finally{conn.disconnect();}
    }
}
