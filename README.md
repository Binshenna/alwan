# ألوان 🎴 — لعبة ورق أونلاين مع شات

## التشغيل في Termux

```bash
cd ~/alwan && node server.js
```

افتح المتصفح على `http://127.0.0.1:3000`

## اللعب مع أصحابك (رابط مؤقت)

افتح جلسة ثانية في Termux وشغّل:

```bash
cloudflared tunnel --url http://localhost:3000 2>&1 | grep --line-buffered -o 'https://[a-z0-9-]*\.trycloudflare\.com'
```

## سيرفر ثابت على Render (رابط دائم ومجاني)

1. سوّ حساب في github.com، وبعدها حساب في render.com وسجّل فيه بحساب GitHub.
2. ارفع اللعبة على GitHub من Termux:
   ```bash
   pkg install -y git gh
   gh auth login
   cd ~/alwan
   git init -b main && git add . && git commit -m "ألوان"
   gh repo create alwan --public --source . --push
   ```
3. في Render اختر **New → Web Service**، واختر مستودع `alwan`، وعبّي الخانات كذا:
   - Runtime: **Node**
   - Build Command: `echo ok`
   - Start Command: `node server.js`
   - Instance Type: **Free**
4. بعد دقيقتين يعطيك رابط مثل `https://alwan-xxxx.onrender.com`

السيرفر المجاني ينام إذا ما أحد دخل 15 دقيقة، وأول فتحة بعدها تاخذ حوالي دقيقة.

لتحديث اللعبة على Render بعد أي تعديل:

```bash
cd ~/alwan && git add . && git commit -m "تحديث" && git push
```

## بناء تطبيق APK

```bash
bash ~/alwan/build-apk.sh https://alwan-xxxx.onrender.com
```

التطبيق ينحفظ في مجلد التنزيلات باسم `alwan.apk`.

## القوانين

- كل لاعب يبدأ بـ 7 أوراق، وتلعب ورقة بنفس اللون أو نفس الرقم/الرمز
- ⊘ تخطّي، ⇄ عكس، +2 اللي بعدك يسحب ورقتين
- ✦ تغيير اللون، +4 تختار اللون واللي بعدك يسحب 4
- 🔥 التكديس: على +2 تنزل +2 (أي لون) أو +4، وعلى +4 تنزل +4 بس، واللي بعدك يسحب المجموع
- 🛡️ البيضاء (4 في الدسته): تنزل أي وقت واللون يبقى، وتلغي +2 و +4
- 📣 لما يبقى لك ورقتين اضغط «ورقة وحدة!» قبل ما تلعب، لو نسيت أي أحد يضغط «مسكتك!» وتسحب ورقتين
- ⏰ كل دور 25 ثانية
- النقاط آخر الجولة: الأرقام بقيمتها، التخطّي والعكس و+2 = 20، تغيير اللون و+4 = 40، البيضاء = 50
- اللي يوصل 200 أو 400 نقطة يطلع برع، وآخر واحد يبقى هو البطل 👑
