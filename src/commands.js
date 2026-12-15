const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const commands = [
 new SlashCommandBuilder().setName('say').setDescription('خل البوت يرسل كلامك').addStringOption(o=>o.setName('message').setDescription('الكلام اللي تبيه').setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
 new SlashCommandBuilder().setName('ban').setDescription('حظر عضو').addUserOption(o=>o.setName('user').setDescription('العضو').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('السبب')),
 new SlashCommandBuilder().setName('kick').setDescription('طرد عضو').addUserOption(o=>o.setName('user').setDescription('العضو').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('السبب')),
 new SlashCommandBuilder().setName('timeout').setDescription('إعطاء عضو تايم أوت').addUserOption(o=>o.setName('user').setDescription('العضو').setRequired(true)).addIntegerOption(o=>o.setName('minutes').setDescription('المدة بالدقائق').setRequired(true).setMinValue(1).setMaxValue(40320)).addStringOption(o=>o.setName('reason').setDescription('السبب')),
 new SlashCommandBuilder().setName('clear').setDescription('مسح رسائل').addIntegerOption(o=>o.setName('amount').setDescription('عدد الرسائل').setRequired(true).setMinValue(1).setMaxValue(100)),
 new SlashCommandBuilder().setName('slowmode').setDescription('تحديد بطء الروم').addIntegerOption(o=>o.setName('seconds').setDescription('الثواني').setRequired(true).setMinValue(0).setMaxValue(21600)),
 new SlashCommandBuilder().setName('embed').setDescription('إنشاء إيمبد').addStringOption(o=>o.setName('title').setDescription('العنوان').setRequired(true)).addStringOption(o=>o.setName('description').setDescription('الوصف').setRequired(true)).addStringOption(o=>o.setName('color').setDescription('لون HEX مثل #5865F2')),
 new SlashCommandBuilder().setName('welcome').setDescription('تحديد روم الترحيب').addChannelOption(o=>o.setName('channel').setDescription('الروم').addChannelTypes(ChannelType.GuildText).setRequired(true)),
 new SlashCommandBuilder().setName('autorole').setDescription('تحديد الرتبة التلقائية').addRoleOption(o=>o.setName('role').setDescription('الرتبة').setRequired(true)),
 new SlashCommandBuilder().setName('logs').setDescription('تحديد روم السجلات').addChannelOption(o=>o.setName('channel').setDescription('الروم').addChannelTypes(ChannelType.GuildText).setRequired(true)),
 new SlashCommandBuilder().setName('ticketpanel').setDescription('إنشاء لوحة التذاكر').addChannelOption(o=>o.setName('channel').setDescription('الروم').addChannelTypes(ChannelType.GuildText).setRequired(true)),
 new SlashCommandBuilder().setName('suggest').setDescription('إرسال اقتراح').addStringOption(o=>o.setName('text').setDescription('اقتراحك').setRequired(true)),
 new SlashCommandBuilder().setName('giveaway').setDescription('بدء قيف أواي').addStringOption(o=>o.setName('prize').setDescription('الجائزة').setRequired(true)).addIntegerOption(o=>o.setName('minutes').setDescription('المدة بالدقائق').setRequired(true).setMinValue(1)).addIntegerOption(o=>o.setName('winners').setDescription('عدد الفائزين').setMinValue(1)),
 new SlashCommandBuilder().setName('rank').setDescription('عرض مستواك'),
 new SlashCommandBuilder().setName('help').setDescription('عرض أوامر البوت')
];
module.exports = commands.map(c=>c.toJSON());
