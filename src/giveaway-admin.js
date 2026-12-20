'use strict';

async function manageGiveaway({ db, guildId, messageId, action, finishGiveaway }) {
  if (!db || typeof guildId !== 'string' || typeof messageId !== 'string') throw new Error('بيانات القيف أواي غير صالحة.');
  const giveaway = db.prepare('SELECT message_id FROM giveaways WHERE message_id=? AND guild=?').get(messageId, guildId);
  if (!giveaway) throw new Error('القيف أواي غير موجود في السيرفر المحدد.');
  if (action !== 'end' && action !== 'reroll') throw new Error('الإجراء غير مدعوم.');
  if (typeof finishGiveaway !== 'function') throw new Error('خدمة القيف أواي غير جاهزة.');
  const result = await finishGiveaway(messageId, action === 'reroll');
  if (result?.error) throw new Error(result.error);
  return { messageId, action, winners: result?.winners || [] };
}

module.exports = { manageGiveaway };
