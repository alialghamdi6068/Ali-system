'use strict';

const { AttachmentBuilder } = require('discord.js');

async function manageTicket({ db, guild, channelId, action, logsChannelId }) {
  if (!db || !guild?.id || typeof channelId !== 'string' || !/^\d{17,20}$/.test(channelId)) throw new Error('بيانات التذكرة غير صالحة.');
  const ticket = db.prepare('SELECT * FROM tickets WHERE channel=? AND guild=?').get(channelId, guild.id);
  if (!ticket || ticket.status === 'deleted') throw new Error('التذكرة غير موجودة أو محذوفة.');
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased?.() || channel.guildId !== guild.id) throw new Error('روم التذكرة غير موجود.');
  if (action === 'close') {
    if (ticket.status !== 'open') throw new Error('التذكرة مقفلة من قبل.');
    await channel.permissionOverwrites.edit(ticket.owner, { SendMessages: false });
    db.prepare("UPDATE tickets SET status='closed' WHERE channel=? AND guild=?").run(channelId, guild.id);
    return { channelId, status: 'closed' };
  }
  if (action === 'reopen') {
    if (ticket.status !== 'closed') throw new Error('التذكرة مو مقفلة.');
    await channel.permissionOverwrites.edit(ticket.owner, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
    db.prepare("UPDATE tickets SET status='open' WHERE channel=? AND guild=?").run(channelId, guild.id);
    return { channelId, status: 'open' };
  }
  if (action === 'delete') {
    if (typeof logsChannelId !== 'string' || !/^\d{17,20}$/.test(logsChannelId)) throw new Error('حدد روم السجلات أول عشان نحفظ نسخة التذكرة.');
    const logs = await guild.channels.fetch(logsChannelId).catch(() => null);
    if (!logs?.isTextBased?.() || logs.guildId !== guild.id) throw new Error('روم السجلات غير صالح.');
    const history = [];
    let before;
    for (let page = 0; page < 10; page++) {
      const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
      if (!batch?.size) break;
      const messages = [...batch.values()];
      history.push(...messages);
      before = messages.at(-1)?.id || [...batch.keys()].at(-1);
      if (batch.size < 100) break;
    }
    const transcript = history.sort((a,b)=>a.createdTimestamp-b.createdTimestamp).map(message =>
      '['+new Date(message.createdTimestamp).toISOString()+'] '+(message.author?.tag||'Unknown')+': '+(message.content||'[بدون نص]')+
      (message.attachments?.size?' | مرفقات: '+[...message.attachments.values()].map(file=>file.url).join(' , '):'')
    ).join('\n') || 'ما فيه رسائل في التذكرة.';
    const attachment = new AttachmentBuilder(Buffer.from(transcript,'utf8'), { name: 'ticket-'+(ticket.ticket_number||channelId)+'.txt' });
    await logs.send({ content:'🧾 نسخة التذكرة رقم '+(ticket.ticket_number||'—'), files:[attachment] });
    await channel.delete('Ticket deleted from Ali Studio');
    db.prepare("UPDATE tickets SET status='deleted' WHERE channel=? AND guild=?").run(channelId,guild.id);
    return { channelId, status:'deleted', transcriptMessages:history.length };
  }
  throw new Error('إجراء التذكرة غير مدعوم.');
}

module.exports = { manageTicket };
