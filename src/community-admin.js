'use strict';

const { EmbedBuilder } = require('discord.js');

async function manageCommunityRequest({ db, guild, kind, messageId, action }) {
  if (!db || !guild?.id || typeof messageId !== 'string' || !/^\d{17,20}$/.test(messageId)) throw new Error('بيانات الطلب غير صالحة.');
  if (kind !== 'suggestions' && kind !== 'applications') throw new Error('نوع الطلب غير مدعوم.');
  if (action !== 'accepted' && action !== 'rejected') throw new Error('القرار غير مدعوم.');
  const row = kind === 'suggestions'
    ? db.prepare('SELECT message_id,channel,status FROM suggestions WHERE message_id=? AND guild=?').get(messageId,guild.id)
    : db.prepare('SELECT message_id,channel,status FROM applications WHERE message_id=? AND guild=?').get(messageId,guild.id);
  if (!row || !row.channel) throw new Error('الطلب غير موجود في السيرفر المحدد أو ما عنده بيانات كافية.');
  if (row.status !== 'pending') throw new Error('سبق وتم التعامل مع هذا الطلب.');
  const channel = await guild.channels.fetch(row.channel).catch(() => null);
  if (!channel?.isTextBased?.() || channel.guildId !== guild.id) throw new Error('روم الطلب غير موجود.');
  const message = await channel.messages.fetch(messageId).catch(() => null);
  if (!message?.embeds?.[0]) throw new Error('رسالة الطلب غير موجودة.');
  const accepted = action === 'accepted';
  const embed = EmbedBuilder.from(message.embeds[0])
    .setColor(accepted ? 0x2ECC71 : 0xE74C3C)
    .setFooter({ text: accepted ? 'تم قبول الطلب من لوحة Ali Studio' : 'تم رفض الطلب من لوحة Ali Studio' });
  await message.edit({ embeds:[embed], components:[] });
  if (kind === 'suggestions') db.prepare('UPDATE suggestions SET status=? WHERE message_id=? AND guild=?').run(action,messageId,guild.id);
  else db.prepare('UPDATE applications SET status=? WHERE message_id=? AND guild=?').run(action,messageId,guild.id);
  return { messageId, kind, status:action };
}

module.exports = { manageCommunityRequest };
