# Ali System

بوت إدارة Discord مبني على Discord.js v14 وNode.js 20.11+، مع قاعدة بيانات SQLite تحفظ الإعدادات والتذاكر والقيف أواي.

## التشغيل
1. ثبّت Node.js 20.11 أو أحدث.
2. نفّذ npm install.
3. انسخ .env.example إلى .env وحط توكن البوت وApplication ID.
4. من Discord Developer Portal فعّل Server Members Intent وMessage Content Intent.
5. أعط البوت الصلاحيات المناسبة، ثم نفّذ npm run deploy.
6. شغّل البوت بـ npm start، أو npm test لتشغيل الاختبارات.

## الأنظمة
- إدارة: /ban /kick /timeout /clear /slowmode /lock /unlock /role.
- رسائل: /say يدعم منشن المستخدمين والرتب وeveryone وhere، و/announce.
- تخصيص: /welcome /autorole /logs /config.
- Embed Builder: /embed يفتح نموذج تفاعلي للعنوان والوصف واللون.
- التذاكر: /ticketpanel، فتح خاص، قفل، إعادة فتح من الستاف، حذف مع transcript نصي يرسل للسجلات، ومنع تذكرة مفتوحة ثانية لنفس العضو.
- الاقتراحات: /suggest مع تصويت وأزرار قبول ورفض للإدارة.
- التقديمات: /applicationpanel، نموذج تقديم خاص، وأزرار قبول ورفض.
- Giveaway: /giveaway بدخول بزر، تخزين المشاركين والموعد في SQLite، استكمال المؤقت بعد إعادة التشغيل، و/reroll.
- معلومات وتصويت: /userinfo /serverinfo /poll /help.

كل الإعدادات مستقلة لكل سيرفر. لا يوجد نظام لفلات أو Goodbye أو Anti-Raid.

## الإعداد الأول
- /welcome channel:#welcome
- /logs channel:#logs
- /config suggestions:#suggestions applications:#applications ticketstaff:@Staff ticketcategory:Tickets
- /ticketpanel channel:#support
- /applicationpanel channel:#applications

## صلاحيات البوت
View Channels, Send Messages, Embed Links, Read Message History, Manage Channels, Manage Messages, Manage Roles, Moderate Members, Kick Members, Ban Members, Attach Files, Add Reactions. رتبة البوت لازم تكون أعلى من الرتب اللي يديرها.

## ملاحظات
- /clear لا يستطيع حذف الرسائل الأقدم من 14 يومًا بسبب قيود Discord.
- قاعدة البيانات ali-system.sqlite تُنشأ تلقائيًا في مجلد التشغيل؛ احتفظ بنسخة احتياطية منها.
- لا ترفع ملف .env ولا تشارك التوكن.
- السجلات تشمل دخول/خروج الأعضاء، حذف/تعديل الرسائل، وإجراءات الإدارة والتذاكر.
