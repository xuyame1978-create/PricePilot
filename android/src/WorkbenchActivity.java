package cn.pricepilot.workbench;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.Map;

public final class WorkbenchActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int PICK_CSV = 10;
    private WebView web;
    private PhoneBridge bridge;
    private ValueCallback<Uri[]> chooser;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (WebView.getCurrentWebViewPackage() == null ||
                Integer.parseInt(WebView.getCurrentWebViewPackage().versionName.split("[.]")[0]) < 97) {
            new AlertDialog.Builder(this).setMessage("请先将 Android 系统 WebView 或 Chrome 更新到 97 或更高版本，再打开价有据。")
                .setPositiveButton("知道了", (dialog, which) -> finish()).setOnCancelListener(dialog -> finish()).show();
            return;
        }
        web = new WebView(this);
        android.widget.FrameLayout root = new android.widget.FrameLayout(this);
        root.setBackgroundColor(Color.rgb(248, 250, 255));
        root.addView(web);
        setContentView(root);
        web.setBackgroundColor(Color.rgb(248, 250, 255));
        getWindow().setStatusBarColor(Color.rgb(39, 86, 216));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets pad = insets.getInsets(WindowInsets.Type.systemBars() |
                    WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(pad.left, pad.top, pad.right, pad.bottom);
                return WindowInsets.CONSUMED;
            });
            int lightBars = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(lightBars, lightBars);
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
        }
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri url = req.getUrl();
                String file = url.getPath();
                if ("GET".equals(req.getMethod()) && ORIGIN.equals(url.getScheme() + "://" + url.getEncodedAuthority()) &&
                        file != null && file.matches("/(?:index[.]html|pricepilot[.]svg|[a-z-]+[.](?:css|js))")) {
                    String type = file.equals("/pricepilot.svg") ? "image/svg+xml" : file.endsWith(".html") ? "text/html" : file.endsWith(".js") ? "application/javascript" : "text/css";
                    Map<String,String> headers = Collections.singletonMap("Content-Security-Policy",
                        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
                    try {
                        return new WebResourceResponse(type, "UTF-8", 200, "OK", headers, getAssets().open(file.substring(1)));
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", Collections.emptyMap(),
                        new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri url = req.getUrl();
                if (ORIGIN.equals(url.getScheme() + "://" + url.getEncodedAuthority()))
                    return !"/index.html".equals(url.getPath());
                if (req.isForMainFrame() && req.hasGesture() && ("http".equals(url.getScheme()) || "https".equals(url.getScheme()))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE)); }
                    catch (ActivityNotFoundException e) { Toast.makeText(WorkbenchActivity.this, "手机上没有可打开来源链接的浏览器", Toast.LENGTH_LONG).show(); }
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(pick, PICK_CSV); }
                catch (ActivityNotFoundException e) { chooser.onReceiveValue(null); chooser = null; }
                return true;
            }
        });
        bridge = new PhoneBridge(this, web);
        web.addJavascriptInterface(bridge, "PricePilotNative");
        web.loadUrl(ORIGIN + "/index.html");
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_CSV || chooser == null) return;
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        chooser.onReceiveValue(uri != null && "content".equals(uri.getScheme()) ? new Uri[]{uri} : null);
        chooser = null;
    }
    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("(function(){var d=document.querySelector('dialog[open]');if(d){d.close();return true}return false})()", result -> {
            if (!"true".equals(result)) { if (web.canGoBack()) web.goBack(); else finish(); }
        });
    }
    @Override protected void onDestroy() {
        if (chooser != null) chooser.onReceiveValue(null);
        if (web != null) {
            bridge.close();
            web.removeJavascriptInterface("PricePilotNative");
            web.destroy();
        }
        super.onDestroy();
    }
}
