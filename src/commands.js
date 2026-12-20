const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const p=PermissionFlagsBits;
const commands=[
new SlashCommandBuilder().setName('dm').setDescription('إرسال رسالة خاصة لعضو أو رتبة').addStringOption(o=>o.setName('message').setDescription('نص الرسالة').setMaxLength(1800).setRequired(true)).addUserOption(o=>o.setName('user').setDescription('عضو واحد')).addRoleOption(o=>o.setName('role').setDescription('إرسال لأعضاء رتبة')).setDefaultMemberPermissions(p.ManageGuild),
new SlashCommandBuilder().setName('ban').setDescription('حظر عضو').addUserOption(o=>o.setName('user').setDescription('العضو').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('السبب')),
new SlashCommandBuilder().setName('kick').setDescription('طرد عضو').addUserOption(o=>o.setName('user').setDescription('العضو').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('السبب')),
new SlashCommandBuilder().setName('timeout').setDescription('إعطاء تايم أوت').addUserOption(o=>o.setName('user').setDescription('العضو').setRequired(true)).addIntegerOption(o=>o.setName('minutes').setDescription('بالدقائق').setMinValue(1).setMaxValue(40320).setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('السبب')),
new SlashCommandBuilder().setName('clear').setDescription('مسح رسائل').addIntegerOption(o=>o.setName('amount').setDescription('العدد').setMinValue(1).setMaxValue(100).setRequired(true)),
new SlashCommandBuilder().setName('slowmode').setDescription('تحديد بطء الروم').addIntegerOption(o=>o.setName('seconds').setDescription('الثواني').setMinValue(0).setMaxValue(21600).setRequired(true)),
new SlashCommandBuilder().setName('lock').setDescription('قفل الروم'),
new SlashCommandBuilder().setName('unlock').setDescription('فتح الروم'),
new SlashCommandBuilder().setName('embed').setDescription('فتح مصمم الإيمبد التفاعلي').setDefaultMemberPermissions(p.ManageMessages),
new SlashCommandBuilder().setName('welcome').setDescription('تحديد روم الترحيب').addChannelOption(o=>o.setName('channel').setDescription('الروم').addChannelTypes(ChannelType.GuildText).setRequired(true)).setDefaultMemberPermissions(p.ManageGuild),
new SlashCommandBuilder().setName('autorole').setDescription('تحديد الرتبة التلقائية').addRoleOption(o=>o.setName('role').setDescription('الرتبة').setRequired(true)).setDefaultMemberPermissions(p.ManageGuild),
new SlashCommandBuilder().setName('logs').setDescription('تحديد روم السجلات').addChannelOption(o=>o.setName('channel').setDescription('الروم').addChannelTypes(ChannelType.GuildText).setRequired(true)).setDefaultMemberPermissions(p.ManageGuild),
new SlashCommandBuilder().setName('config').setDescription('إعدادات أنظمة البوت').addChannelOption(o=>o.setName('suggestions').setDescription('روم الاقتراحات').addChannelTypes(ChannelType.GuildText)).addChannelOption(o=>o.setName('applications').setDescription('روم التقديمات').addChannelTypes(ChannelType.GuildText)).addRoleOption(o=>o.setName('ticketstaff').setDescription('رتبة طاقم التذاكر')).addChannelOption(o=>o.setName('ticketcategory').setDescription('تصنيف قنوات التذاكر').addChannelTypes(ChannelType.GuildCategory)).setDefaultMemberPermissions(p.ManageGuild),
new SlashCommandBuilder().setName('ticketpanel').setDescription('إرسال لوحة التذاكر').addChannelOption(o=>o.setName('channel').setDescription('الروم').addChannelTypes(ChannelType.GuildText).setRequired(true)).setDefaultMemberPermissions(p.ManageGuild),
new SlashCommandBuilder().setName('ticketdelete').setDescription('حذف التذكرة الحالية مع نسخة نصية'),
new SlashCommandBuilder().setName('suggest').setDescription('إرسال اقتراح').addStringOption(o=>o.setName('text').setDescription('اقتراحك').setMaxLength(1800).setRequired(true)),
new SlashCommandBuilder().setName('applicationpanel').setDescription('إرسال لوحة التقديمات').addChannelOption(o=>o.setName('channel').setDescription('الروم').addChannelTypes(ChannelType.GuildText).setRequired(true)).setDefaultMemberPermissions(p.ManageGuild),
new SlashCommandBuilder().setName('giveaway').setDescription('بدء قيف أواي').addStringOption(o=>o.setName('prize').setDescription('الجائزة').setMaxLength(200).setRequired(true)).addIntegerOption(o=>o.setName('minutes').setDescription('المدة بالدقائق').setMinValue(1).setMaxValue(43200).setRequired(true)).addIntegerOption(o=>o.setName('winners').setDescription('عدد الفائزين').setMinValue(1).setMaxValue(20)).setDefaultMemberPermissions(p.ManageGuild),
new SlashCommandBuilder().setName('reroll').setDescription('اختيار فائزين جدد').addStringOption(o=>o.setName('message_id').setDescription('معرّف رسالة القيف أواي').setRequired(true)).setDefaultMemberPermissions(p.ManageGuild),
new SlashCommandBuilder().setName('announce').setDescription('إرسال إعلان نصي').addChannelOption(o=>o.setName('channel').setDescription('روم الإعلان').addChannelTypes(ChannelType.GuildText).setRequired(true)).addStringOption(o=>o.setName('message').setDescription('نص الإعلان').setMaxLength(1900).setRequired(true)).setDefaultMemberPermissions(p.ManageGuild),
new SlashCommandBuilder().setName('role').setDescription('إضافة أو إزالة رتبة').addStringOption(o=>o.setName('action').setDescription('العملية').setRequired(true).addChoices({name:'add',value:'add'},{name:'remove',value:'remove'})).addUserOption(o=>o.setName('user').setDescription('العضو').setRequired(true)).addRoleOption(o=>o.setName('role').setDescription('الرتبة').setRequired(true)).setDefaultMemberPermissions(p.ManageRoles),
new SlashCommandBuilder().setName('userinfo').setDescription('معلومات عضو').addUserOption(o=>o.setName('user').setDescription('العضو')),
new SlashCommandBuilder().setName('serverinfo').setDescription('معلومات السيرفر'),
new SlashCommandBuilder().setName('poll').setDescription('إنشاء تصويت').addStringOption(o=>o.setName('question').setDescription('السؤال').setMaxLength(250).setRequired(true)),
new SlashCommandBuilder().setName('help').setDescription('عرض كل أوامر البوت')
];
module.exports=commands.map(c=>c.toJSON());
