package de.notizbuecher.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.*;
import java.io.*;
import java.util.*;

/** Zeigt die mitgelieferte Notizbuch-Seite offline an und ergänzt Mikrofon, Dateiauswahl und Speichern. */
public class MainActivity extends Activity {
    // Von Android für App-eigene Dateien reservierte Adresse; geht nie ins Netz. https ist Pflicht fürs Mikrofon.
    static final String HOST = "appassets.androidplatform.net";
    static final int PICK = 1, SAVE = 2, MIC = 3;
    WebView web;
    ValueCallback<Uri[]> picker;
    PermissionRequest mic;
    OutputStream out;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new Bridge(), "NBAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return serve(r.getUrl()); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !HOST.equals(r.getUrl().getHost()); }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picker != null) picker.onReceiveValue(null);
                picker = cb;
                boolean pdf = Arrays.toString(p.getAcceptTypes()).contains("pdf");
                try {
                    startActivityForResult(new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(pdf ? "application/pdf" : "image/*"), PICK);
                } catch (Exception e) { picker = null; cb.onReceiveValue(null); }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest r) {
                if (!Arrays.asList(r.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) { r.deny(); return; }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) grant(r);
                else { mic = r; requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC); }
            }
        });
        web.loadUrl("https://" + HOST + "/index.html");
    }

    static void grant(PermissionRequest r) { r.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE}); }

    WebResourceResponse serve(Uri u) {
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-cache");
        String p = u.getPath() == null ? "" : u.getPath();
        if (HOST.equals(u.getHost()) && !p.contains("..")) try {
            String type = p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : p.endsWith(".css") ? "text/css" : p.endsWith(".woff2") ? "font/woff2" : "application/octet-stream";
            return new WebResourceResponse(type, type.startsWith("text") ? "utf-8" : null, 200, "OK", h, getAssets().open("www" + p));
        } catch (IOException ignored) { }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, new ByteArrayInputStream(new byte[0]));
    }

    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        if (code != MIC || mic == null) return;
        if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) grant(mic); else mic.deny();
        mic = null;
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == PICK && picker != null) {
            picker.onReceiveValue(uri == null ? null : new Uri[]{uri});
            picker = null;
        } else if (code == SAVE) {
            if (uri == null) { saved("declined"); return; }
            new Thread(() -> {
                String r = "ok";
                try (InputStream i = new FileInputStream(tmp()); OutputStream o = getContentResolver().openOutputStream(uri, "w")) {
                    byte[] buf = new byte[65536];
                    for (int n; (n = i.read(buf)) > 0; ) o.write(buf, 0, n);
                } catch (Exception e) { r = "failed"; }
                tmp().delete();
                saved(r);
            }).start();
        }
    }

    File tmp() { return new File(getCacheDir(), "export"); }
    void saved(String r) { runOnUiThread(() -> web.evaluateJavascript("NBsaved('" + r + "')", null)); }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.NBback ? NBback() : false", v -> { if (!"true".equals(v)) moveTaskToBack(true); });
    }

    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

    class Bridge {
        @JavascriptInterface public boolean chunk(String b64, boolean first) {
            try {
                if (first) { if (out != null) out.close(); out = new FileOutputStream(tmp()); }
                out.write(Base64.decode(b64, Base64.DEFAULT));
                return true;
            } catch (Exception e) { return false; }
        }
        @JavascriptInterface public void save(String name, String mime) {
            try { out.close(); out = null; } catch (Exception e) { saved("failed"); return; }
            runOnUiThread(() -> {
                try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name), SAVE); }
                catch (Exception e) { saved("failed"); }
            });
        }
        @JavascriptInterface public void awake(boolean on) {
            runOnUiThread(() -> { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); });
        }
    }
}
