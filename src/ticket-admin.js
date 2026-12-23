'use strict';

const { AttachmentBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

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
      const author = message.member?.displayName || message.author?.globalName || message.author?.username || 'عضو غير معروف';
      const attachments = message.attachments?.size
        ? ' | مرفقات: ' + [...message.attachments.values()].map(file => file.url).join(' , ')
        : '';
      return '[' + new Date(message.createdTimestamp).toLocaleString('ar-SA') + '] ' + author + ': ' + (message.content || '[بدون نص]') + attachments;
    })
    .join('\n') || 'ما فيه رسائل في التذكرة.';
  return { history, transcript };
}

async function updateTicketPanel(channel, ticket, state, actorId, reason, preferredMessageId) {
  // Prefer the exact panel that initiated the close/reopen interaction. Older DB rows
  // may have a missing or stale message_id, so the caller's verified message wins.
  const panelMessageId = preferredMessageId || ticket.message_id;
  let message = panelMessageId
    ? await channel.messages.fetch(panelMessageId).catch(() => null)
    : null;
  if (!message) {
    const recent = await channel.messages.fetch({ limit: 100 });
    message = [...recent.values()].find(candidate =>
      candidate.components?.some(row => row.components?.some(component =>
        ['ticket_claim', 'ticket_close', 'ticket_reopen', 'ticket_delete'].includes(component.customId)
      ))
    ) || null;
  }
  if (!message) throw new Error('ما لقينا رسالة لوحة التذكرة؛ لم نكمل تغيير الحالة.');
  const embed = message.embeds?.[0]
    ? EmbedBuilder.from(message.embeds[0])
    : new EmbedBuilder().setColor(0x5865F2);
  let row;
  if (state === 'closed') {
    embed.setTitle('تم إغلاق التذكرة 🔒')
      .setDescription('**سبب الإغلاق:** ' + reason + '\n**بواسطة:** <@' + actorId + '>');
    row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket_reopen').setLabel('إعادة فتح').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('ticket_delete').setLabel('حذف التذكرة').setStyle(ButtonStyle.Danger)
    );
  } else {
    embed.setTitle('🔓 التذكرة رجعت مفتوحة')
      .setDescription('تمت إعادة فتح التذكرة بواسطة <@' + actorId + '>. يمكن متابعة المحادثة الآن.');
    row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket_claim').setLabel('استلام التذكرة').setEmoji('🙋').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('ticket_close').setLabel('إغلاق التذكرة').setStyle(ButtonStyle.Danger)
    );
  }
  await message.edit({ embeds: [embed], components: [row] });
}


function extractTicketOwnerId(messages) {
  const candidates = [];
  for (const message of messages || []) {
    if (message?.content) candidates.push(message.content);
    for (const embed of message?.embeds || []) {
      if (embed?.description) candidates.push(embed.description);
      for (const field of embed?.fields || []) {
        if (field?.name) candidates.push(field.name);
        if (field?.value) candidates.push(field.value);
      }
    }
  }
  for (const value of candidates) {
    const match = String(value).match(/<@!?([0-9]{17,20})>/);
    if (match) return match[1];
  }
  return null;
}

function inferTicketStatus(panel, ownerOverwrite) {
  const ids = panel?.components?.flatMap(row => row.components || []).map(component => component.customId) || [];
  if (ids.some(id => ['ticket_reopen', 'ticket_delete'].includes(id))) return 'closed';
  if (ids.some(id => ['ticket_claim', 'ticket_close'].includes(id))) return 'open';
  if (ownerOverwrite?.deny?.has?.('SendMessages')) return 'closed';
  if (ownerOverwrite?.allow?.has?.('SendMessages')) return 'open';
  return null;
}

async function getOrRecoverTicket({ db, guild, channelId }) {
  let ticket = db.prepare('SELECT * FROM tickets WHERE channel=? AND guild=?').get(channelId, guild.id);
  if (ticket) return ticket;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased?.() || channel.guildId !== guild.id) {
    throw new Error('ما لقينا سجل التذكرة، والروم نفسه غير موجود أو ما نقدر نوصل له.');
  }
  let messages;
  try {
    messages = await channel.messages.fetch({ limit: 100 });
  } catch {
    throw new Error('ما قدرت أقرأ رسائل التذكرة لاستعادة سجلها. تأكد من صلاحية View Channel وRead Message History للبوت.');
  }
  const messageList = [...messages.values()];
  const panel = messageList.find(message =>
    message.components?.some(row => row.components?.some(component =>
      ['ticket_claim', 'ticket_close', 'ticket_reopen', 'ticket_delete'].includes(component.customId)
    ))
  ) || null;
  // The ticket panel is authoritative; later chat messages can mention other users.
  const ownerMessages = panel ? [panel, ...messageList.filter(message => message.id !== panel.id)] : messageList;
  let ownerId = extractTicketOwnerId(ownerMessages);
  if (!ownerId) {
    const overwrites = [...(channel.permissionOverwrites?.cache?.values?.() || [])];
    const memberOverwrites = overwrites.filter(overwrite =>
      overwrite.type === 1 && overwrite.id !== guild.id && overwrite.id !== guild.client?.user?.id &&
      overwrite.allow?.has?.('ViewChannel') && overwrite.allow?.has?.('SendMessages')
    );
    if (memberOverwrites.length === 1) ownerId = memberOverwrites[0].id;
  }
  if (!ownerId) throw new Error('الروم موجود لكن ما قدرت أحدد صاحب التذكرة بأمان؛ ما عدّلت قاعدة البيانات.');
  const recoveredStatus = inferTicketStatus(panel, channel.permissionOverwrites?.cache?.get(ownerId));
  if (!recoveredStatus) throw new Error('لقيت صاحب التذكرة لكن ما قدرت أحدد حالتها بأمان؛ ما عدّلت قاعدة البيانات.');
  const numberMatch = String(channel.topic || channel.name || '').match(/(?:#|・|ticket-)?(\d{1,9})\s*$/i);
  const number = numberMatch ? Number(numberMatch[1]) : null;
  const createdAt = Number(channel.createdTimestamp) || Date.now();
  db.prepare("INSERT OR IGNORE INTO tickets(channel,guild,owner,status,created_at,ticket_number,message_id) VALUES(?,?,?,?,?,?,?)")
    .run(channelId, guild.id, ownerId, recoveredStatus, createdAt, number, panel?.id || null);
  ticket = db.prepare('SELECT * FROM tickets WHERE channel=? AND guild=?').get(channelId, guild.id);
  if (!ticket) throw new Error('تعذر استعادة سجل التذكرة. تأكد من أن قاعدة البيانات المستخدمة هي قاعدة البوت الحالية.');
  return ticket;
}

async function manageTicket({ db, guild, channelId, action, logsChannelId, closedBy, closeReason, actorId, panelMessageId }) {
  if (!db || !guild?.id || typeof channelId !== 'string' || !/^\d{17,20}$/.test(channelId)) {
    throw new Error('بيانات التذكرة غير صالحة.');
  }
  const ticket = await getOrRecoverTicket({ db, guild, channelId });
  if (!ticket || ticket.status === 'deleted') throw new Error('التذكرة غير موجودة أو محذوفة.');
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased?.() || channel.guildId !== guild.id) throw new Error('روم التذكرة غير موجود.');

  if (action === 'claim') {
    if (typeof actorId !== 'string' || !/^\d{17,20}$/.test(actorId)) throw new Error('تعذر تحديد عضو فريق الدعم.');
    const changed = db.prepare("UPDATE tickets SET assigned_to=? WHERE channel=? AND guild=? AND status='open' AND (assigned_to IS NULL OR assigned_to=?)")
      .run(actorId, channelId, guild.id, actorId).changes;
    const current = db.prepare('SELECT assigned_to FROM tickets WHERE channel=? AND guild=?').get(channelId, guild.id);
    if (!changed && current?.assigned_to !== actorId) throw new Error('التذكرة مستلمة بالفعل من عضو آخر في فريق الدعم.');
    return { channelId, status: 'open', assignedTo: actorId, alreadyClaimed: !changed };
  }

  if (action === 'close') {
    const reason = requireCloseReason(closeReason);
    if (typeof closedBy !== 'string' || !/^\d{17,20}$/.test(closedBy)) throw new Error('تعذر تحديد الشخص الذي أغلق التذكرة.');
    const changed = db.prepare("UPDATE tickets SET status='closed',closed_by=?,close_reason=? WHERE channel=? AND guild=? AND status='open'").run(closedBy, reason, channelId, guild.id).changes;
    if (!changed) throw new Error('التذكرة مقفلة من قبل أو تغيرت حالتها.');
    try {
      await channel.permissionOverwrites.edit(ticket.owner, { SendMessages: false });
      await updateTicketPanel(channel, ticket, 'closed', closedBy, reason, panelMessageId);
    } catch (error) {
      db.prepare("UPDATE tickets SET status='open',closed_by=NULL,close_reason=NULL WHERE channel=? AND guild=? AND status='closed' AND closed_by=?").run(channelId, guild.id, closedBy);
      await channel.permissionOverwrites.edit(ticket.owner, { SendMessages: true }).catch(() => {});
      throw error;
    }
    return { channelId, status: 'closed', closedBy, closeReason: reason };
  }

  if (action === 'reopen') {
    const changed = db.prepare("UPDATE tickets SET status='open' WHERE channel=? AND guild=? AND status='closed'").run(channelId, guild.id).changes;
    if (!changed) throw new Error('التذكرة مو مقفلة أو تغيرت حالتها.');
    try {
      await channel.permissionOverwrites.edit(ticket.owner, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
      await updateTicketPanel(channel, ticket, 'open', actorId || closedBy || 'system');
    } catch (error) {
      db.prepare("UPDATE tickets SET status='closed' WHERE channel=? AND guild=? AND status='open'").run(channelId, guild.id);
      await channel.permissionOverwrites.edit(ticket.owner, { SendMessages: false }).catch(() => {});
      throw error;
    }
    return { channelId, status: 'open' };
  }

  if (action === 'delete') {
    if (ticket.status !== 'closed') throw new Error('اقفل التذكرة أول قبل حذفها وحفظ نسختها.');
    if (logsChannelId === channelId) throw new Error('اختر روم سجلات مختلف عن روم التذكرة.');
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

module.exports = { manageTicket, requireCloseReason, fetchCompleteTranscript, getOrRecoverTicket, extractTicketOwnerId, inferTicketStatus };
