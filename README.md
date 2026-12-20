# Ali System

بوت إدارة Discord مبني على Discord.js v14 وNode.js 22، مع قاعدة بيانات SQLite تحفظ الإعدادات والتذاكر والقيف أواي.

## التشغيل
1. استخدم Node.js 22 LTS.
2. ثبّت الحزم باستخدام `npm install`.
3. أضف `DISCORD_TOKEN` و`CLIENT_ID` و`CLIENT_SECRET` و`DASHBOARD_REDIRECT_URI` في Startup. ما تحتاج `DASHBOARD_OWNER_ID`؛ الوصول محصور برقم Discord المصرح به داخل الكود. المنفذ الافتراضي 3000.
4. من Discord Developer Portal > Bot فعّل **Server Members Intent** و **Message Content Intent**. هذي مطلوبة للترحيب والرتب التلقائية وسجلات الرسائل.
5. تأكد أن البوت مضاف للسيرفر بنطاقي OAuth2: `bot` و `applications.commands`.
6. شغّل `npm start`. يسجّل أوامر Slash العامة أولًا ثم يشغّل البوت. أوامر Global قد تحتاج بعض الوقت حتى تظهر في Discord.
7. شغّل `npm test` للاختبارات.

## لوحة التحكم
- شغّل اللوحة مع البوت على نفس الخدمة، وافتح رابط الخدمة على المنفذ المحدد في `DASHBOARD_PORT` (الافتراضي 3000).
- في Discord Developer Portal > OAuth2 أضف Redirect URL مطابقًا تمامًا لقيمة `DASHBOARD_REDIRECT_URI`.
- الدخول مسموح فقط لحساب Discord ID `1293157778030071920`. أي حساب ثاني يُرفض حتى لو كان مالك تطبيق البوت أو مدير سيرفر. لا تشارك `CLIENT_SECRET` أو `DISCORD_TOKEN`.
- رابط الدخول: `https://YOUR-HOST/auth/discord` بعد ربط نطاق/منفذ اللوحة. استخدم HTTPS في الإنتاج.
- تعديلات الحالة/النشاط عامة على البوت كله، أما إعدادات الرسائل والرومات فهي مستقلة لكل سيرفر.
- صفحة النظرة العامة تعرض أرقام السيرفر المحدد، التكتات، الاقتراحات، القيف أواي، وأحدث التكتات من قاعدة البيانات الحالية بدون إعادة تهيئتها.
- النسخ الاحتياطي ينشئ نسخ SQLite فعلية ويحافظ على آخر 10 نسخ، مع سجل لتغييرات إعدادات الداشبورد.
- جميع واجهات API محمية بجلسة الحساب المصرح به؛ قوائم الرومات والرتب تُقرأ من السيرفر الحالي.

## لوحة Ali Studio
- نظرة عامة وإحصائيات فعلية لكل سيرفر.
- إعدادات عامة مشتركة لحالة البوت وقوالب التكت والترحيب وتشغيل الأنظمة أو إيقافها، مع التحكم بتفعيل أو تعطيل كل أمر سلاش.
- موارد Discord مثل الرومات والرتب تبقى خاصة بالسيرفر المحدد وتظهر بأسمائها في قوائم قابلة للبحث.
- إدارة التكتات: عرض آخر التكتات، قفلها، إعادة فتحها، وحذفها بعد حفظ Transcript في روم السجلات.
- مركز الإشراف: حظر، طرد، تايم أوت، إدارة الرتب، مسح الرسائل، البطء، قفل وفتح الرومات.
- إدارة القيف أواي والاقتراحات والتقديمات، مع حفظ القرارات في SQLite.
- مصمم Embed مستقل عن محرر الإعلان النصي.
- النسخ الاحتياطي وسجل تغييرات الإعدادات والإجراءات.
- كل إجراءات اللوحة محمية بجلسة Discord للحساب المصرح به فقط.

## الأنظمة
- إدارة: /ban /kick /timeout /clear /slowmode /lock /unlock /role. تقدر تعيّن رتبة مشرفين من الداشبورد؛ أوامر الإشراف تقبل الرتبة المحددة أو صلاحية Discord المناسبة.
- رسائل: /say يدعم منشن المستخدمين والرتب وeveryone وhere، و/announce.
- تخصيص: /welcome /autorole /logs /config.
- Embed Builder: /embed يفتح نموذج تفاعلي للعنوان والوصف واللون، والداشبورد فيه مصمم رسائل مع معاينة ونشر مباشر.
- التذاكر: /ticketpanel، فتح خاص، قفل، إعادة فتح من الستاف، حذف مع transcript نصي يرسل للسجلات، ومنع تذكرة مفتوحة ثانية لنفس العضو.
- الاقتراحات: /suggest مع تصويت وأزرار قبول ورفض للإدارة.
- التقديمات: /applicationpanel، نموذج تقديم خاص، وأزرار قبول ورفض.
- Giveaway: /giveaway بدخول بزر، تخزين المشاركين والموعد في SQLite، استكمال المؤقت بعد إعادة التشغيل، و/reroll.
- معلومات وتصويت: /userinfo /serverinfo /poll /help.

إعدادات الشكل والسلوك العامة مثل قوالب التكت والترحيب وحالة الأنظمة مشتركة بين كل السيرفرات. الرومات والرتب والتصنيفات تظل مستقلة لكل سيرفر. لا يوجد نظام لفلات أو Goodbye أو Anti-Raid.

## الإعداد الأول
- /welcome channel:#welcome
- /logs channel:#logs
- /config suggestions:#suggestions applications:#applications ticketstaff:@Staff ticketcategory:Tickets
- /ticketpanel channel:#support
- /applicationpanel channel:#applications

## صلاحيات البوت
View Channels, Send Messages, Embed Links, Read Message History, Manage Channels, Manage Messages, Manage Roles, Moderate Members, Kick Members, Ban Members, Attach Files, Add Reactions. رتبة البوت لازم تكون أعلى من الرتب اللي يديرها.

## ملاحظات
- إذا ظهر `Used disallowed intents` فهذا يعني أن Server Members Intent أو Message Content Intent غير مفعّل من Developer Portal؛ ما يكفي تفعيلها بالكود.
- /clear لا يستطيع حذف الرسائل الأقدم من 14 يومًا بسبب قيود Discord.
- قاعدة البيانات ali-system.sqlite تُنشأ تلقائيًا في مجلد التشغيل؛ احتفظ بنسخة احتياطية منها.
- لا ترفع ملف .env ولا تشارك التوكن.
- السجلات تشمل دخول/خروج الأعضاء، حذف/تعديل الرسائل، وإجراءات الإدارة والتذاكر.
