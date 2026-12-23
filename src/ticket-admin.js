'use strict';

const { AttachmentBuilder } = require('discord.js');

function requireCloseReason(reason) {
  const value = String(reason || '').trim();
  if (value.length < 10 || value.length > 500) {
    throw new Error('سبب الإغلاق مطلوب، ويجب أن يكون بين 10 و500 حرف.');
  }
  return value;
}

async function fetchCompleteTranscript(channel, ticket) {
  const history = [];
  let before;
  for (let page = 0; page < 100; page++) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!batch?.size) break;
    const messages = [...batch.values()];
    history.push(...messages);
    before = messages.at(-1)?.id;
    if (!before || batch.size < 100) break;
    if (page === 99) throw new Error('المحادثة تتجاوز الحد الآمن لحفظ النسخة؛ لم يتم حذف التذكرة.');
  }
  const transcript = history
    .sort((a, b) => a.createdTimestamp - b.createdTimestamp)
    .map(message => {
      const author = message.author?.tag || message.author?.id || 'Unknown';
      const attachments = message.attachments?.size
        ? ' | مرفقات: ' + [...message.attachments.values()].map(file => file.url).join(' , ')
        : '';
      return '[' + new Date(message.createdTimestamp).toISOString() + '] ' + author + ': ' + (message.content || '[بدون نص]') + attachments;
    })
    .join('\n') || 'ما فيه رسائل في التذكرة.';
  return { history, transcript };
}

async function manageTicket({ db, guild, channelId, action, logsChannelId, closedBy, closeReason }) {
  if (!db || !guild?.id || typeof channelId !== 'string' || !/^\d{17,20}$/.test(channelId)) {
    throw new Error('بيانات التذكرة غير صالحة.');
  }
  const ticket = db.prepare('SELECT * FROM tickets WHERE channel=? AND guild=?').get(channelId, guild.id);
  if (!ticket || ticket.status === 'deleted') throw new Error('التذكرة غير موجودة أو محذوفة.');
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased?.() || channel.guildId !== guild.id) throw new Error('روم التذكرة غير موجود.');

  if (action === 'close') {
    const reason = requireCloseReason(closeReason);
    if (typeof closedBy !== 'string' || !/^\d{17,20}$/.test(closedBy)) throw new Error('تعذر تحديد الشخص الذي أغلق التذكرة.');
    const changed = db.prepare("UPDATE tickets SET status='closed',closed_by=?,close_reason=? WHERE channel=? AND guild=? AND status='open'").run(closedBy, reason, channelId, guild.id).changes;
    if (!changed) throw new Error('التذكرة مقفلة من قبل أو تغيرت حالتها.');
    try {
      await channel.permissionOverwrites.edit(ticket.owner, { SendMessages: false });
    } catch (error) {
      db.prepare("UPDATE tickets SET status='open',closed_by=NULL,close_reason=NULL WHERE channel=? AND guild=? AND status='closed' AND closed_by=?").run(channelId, guild.id, closedBy);
      throw error;
    }
    return { channelId, status: 'closed', closedBy, closeReason: reason };
  }

  if (action === 'reopen') {
    const changed = db.prepare("UPDATE tickets SET status='open' WHERE channel=? AND guild=? AND status='closed'").run(channelId, guild.id).changes;
    if (!changed) throw new Error('التذكرة مو مقفلة أو تغيرت حالتها.');
    try {
      await channel.permissionOverwrites.edit(ticket.owner, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
    } catch (error) {
      db.prepare("UPDATE tickets SET status='closed' WHERE channel=? AND guild=? AND status='open'").run(channelId, guild.id);
      throw error;
    }
    return { channelId, status: 'open' };
  }

  if (action === 'delete') {
    if (typeof logsChannelId !== 'string' || !/^\d{17,20}$/.test(logsChannelId)) {
      throw new Error('حدد روم السجلات أول عشان نحفظ نسخة التذكرة.');
    }
    const logs = await guild.channels.fetch(logsChannelId).catch(() => null);
    if (!logs?.isTextBased?.() || logs.guildId !== guild.id) throw new Error('روم السجلات غير صالح.');

    // A transcript must be fully fetched and delivered before the ticket can be deleted.
    const { history, transcript } = await fetchCompleteTranscript(channel, ticket);
    const attachment = new AttachmentBuilder(Buffer.from(transcript, 'utf8'), {
      name: 'ticket-' + (ticket.ticket_number || channelId) + '.txt'
    });
    await logs.send({
      content: '🧾 نسخة التذكرة رقم ' + (ticket.ticket_number || '—') + ' | صاحبها: <@' + ticket.owner + '>',
      files: [attachment],
      allowedMentions: { users: [ticket.owner] }
    });

    const previousStatus = ticket.status;
    const changed = db.prepare("UPDATE tickets SET status='deleted' WHERE channel=? AND guild=? AND status=?").run(channelId, guild.id, previousStatus).changes;
    if (!changed) throw new Error('تغيرت حالة التذكرة أثناء الحذف؛ أعد المحاولة.');
    try {
      await channel.delete('Ticket deleted from 𝗤𝗲𝘃𝗼𝗿𝗮 after transcript delivery');
    } catch (error) {
      db.prepare("UPDATE tickets SET status=? WHERE channel=? AND guild=? AND status='deleted'").run(previousStatus, channelId, guild.id);
      throw error;
    }
    return { channelId, status: 'deleted', transcriptMessages: history.length };
  }

  throw new Error('إجراء التذكرة غير مدعوم.');
}

module.exports = { manageTicket, requireCloseReason, fetchCompleteTranscript };
