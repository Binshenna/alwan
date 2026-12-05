#!/data/data/com.termux/files/usr/bin/bash
# يبني تطبيق «ألوان» APK في Termux
# الاستخدام:  bash build-apk.sh https://رابط-السيرفر
set -e
URL="${1%/}"
if [ -z "$URL" ]; then
  echo "❌ اكتب رابط السيرفر بعد الأمر، مثال:"
  echo "bash build-apk.sh https://alwan-xxxx.onrender.com"
  exit 1
fi

echo "📦 تثبيت أدوات البناء (أول مرة بس)..."
pkg install -y aapt apksigner d8 openjdk-17 >/dev/null

JAR="$PREFIX/share/aapt/android.jar"
[ -f "$JAR" ] || JAR="$(find "$PREFIX" -name android.jar 2>/dev/null | head -1)"
[ -f "$JAR" ] || { echo "❌ ما لقيت android.jar"; exit 1; }

W="$HOME/alwan-apk"
mkdir -p "$W/src/app/alwan" "$W/res/drawable" "$W/build/classes"
cd "$W"
rm -f build/*.apk build/classes.dex

if [ -f "$HOME/alwan/public/icon-192.png" ]; then
  cp "$HOME/alwan/public/icon-192.png" res/drawable/icon.png
else
  echo "❌ ما لقيت أيقونة اللعبة في ~/alwan/public — ثبّت اللعبة أول"; exit 1
fi

cat > AndroidManifest.xml <<EOF
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="app.alwan" android:versionCode="3" android:versionName="2.1">
  <uses-sdk android:minSdkVersion="21" android:targetSdkVersion="33" />
  <uses-permission android:name="android.permission.INTERNET" />
  <uses-permission android:name="android.permission.VIBRATE" />
  <application android:label="ألوان" android:icon="@drawable/icon"
      android:usesCleartextTraffic="true" android:theme="@android:style/Theme.Black.NoTitleBar">
    <activity android:name=".MainActivity" android:exported="true"
        android:screenOrientation="portrait" android:windowSoftInputMode="adjustResize"
        android:configChanges="orientation|screenSize|keyboardHidden">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
    </activity>
  </application>
</manifest>
EOF

cat > src/app/alwan/MainActivity.java <<EOF
package app.alwan;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import java.util.Locale;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
  static final String BASE = "$URL";
  WebView web;
  TextToSpeech tts;
  boolean ttsReady = false;

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    getWindow().setStatusBarColor(Color.parseColor("#0d1530"));
    getWindow().setNavigationBarColor(Color.parseColor("#0a1022"));
    tts = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
      @Override public void onInit(int status) {
        if (status == TextToSpeech.SUCCESS) {
          int r = tts.setLanguage(new Locale("ar", "SA"));
          if (r < 0) r = tts.setLanguage(new Locale("ar"));
          tts.setSpeechRate(1.05f);
          tts.setPitch(0.75f);
          try {
            for (android.speech.tts.Voice v : tts.getVoices()) {
              String n = v.getName().toLowerCase();
              if (v.getLocale().getLanguage().equals("ar") && (n.contains("ard") || n.contains("male")) && !n.contains("female")) { tts.setVoice(v); break; }
            }
          } catch (Exception e) {}
          ttsReady = r >= 0;
        }
      }
    });
    web = new WebView(this);
    web.setBackgroundColor(Color.parseColor("#0d1530"));
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    web.addJavascriptInterface(new Bridge(), "AlwanApp");
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
        if (url.startsWith(BASE)) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception e) {}
        return true;
      }
      @Override public void onReceivedError(WebView v, int code, String desc, String url) {
        v.loadDataWithBaseURL(null,
          "<html dir='rtl'><body style='background:#0d1530;color:#fff;font-family:sans-serif;text-align:center;padding-top:40vh'>"
          + "<h2>ما في اتصال 📵</h2><p>تأكد من النت وجرّب مرة ثانية</p>"
          + "<button onclick=\"location.href='" + BASE + "'\" style='padding:12px 24px;border-radius:12px;border:0;background:#ffc83d;font-size:16px'>إعادة المحاولة</button>"
          + "</body></html>", "text/html", "utf-8", null);
      }
    });
    setContentView(web);
    if (saved != null) web.restoreState(saved); else web.loadUrl(BASE);
  }

  class Bridge {
    @JavascriptInterface public void speak(String text) {
      if (ttsReady) tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "alwan");
    }
    @JavascriptInterface public void share(String text) {
      Intent i = new Intent(Intent.ACTION_SEND);
      i.setType("text/plain");
      i.putExtra(Intent.EXTRA_TEXT, text);
      startActivity(Intent.createChooser(i, "شارك رمز الغرفة"));
    }
  }

  @Override protected void onDestroy() { if (tts != null) tts.shutdown(); super.onDestroy(); }
  @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
  @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }
}
EOF

echo "🔨 ترجمة الكود..."
javac -source 8 -target 8 -encoding UTF-8 -nowarn -cp "$JAR" -d build/classes src/app/alwan/*.java 2>&1 | grep -v "^warning" || true
[ -f build/classes/app/alwan/MainActivity.class ] || { echo "❌ فشلت الترجمة"; exit 1; }
d8 --min-api 21 --lib "$JAR" --output build build/classes/app/alwan/*.class

echo "📦 تجميع الـ APK..."
aapt package -f -M AndroidManifest.xml -S res -I "$JAR" -F build/unsigned.apk
(cd build && aapt add unsigned.apk classes.dex >/dev/null)

KS="$HOME/.alwan-key.jks"
if [ ! -f "$KS" ]; then
  keytool -genkeypair -keystore "$KS" -alias alwan -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass alwan123 -keypass alwan123 -dname "CN=Alwan" >/dev/null 2>&1
fi
apksigner sign --ks "$KS" --ks-pass pass:alwan123 --key-pass pass:alwan123 --out build/alwan.apk build/unsigned.apk

if cp build/alwan.apk "$HOME/storage/downloads/alwan.apk" 2>/dev/null; then OUT="مجلد التنزيلات (alwan.apk)"; else OUT="$W/build/alwan.apk"; fi
echo ""
echo "✅ تم! التطبيق في: $OUT"
echo "افتح مدير الملفات وثبّته 🎴"
