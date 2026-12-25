'use strict';

function createAbuseGuard(options = {}) {
  const now = options.now || Date.now;
  const joinLimit = options.joinLimit ?? 8;
  const joinWindowMs = options.joinWindowMs ?? 15000;
  const alertCooldownMs = options.alertCooldownMs ?? 60000;
  const messageLimit = options.messageLimit ?? 6;
  const messageWindowMs = options.messageWindowMs ?? 8000;
  const duplicateLimit = options.duplicateLimit ?? 4;
  const duplicateWindowMs = options.duplicateWindowMs ?? 20000;
  const mentionLimit = options.mentionLimit ?? 5;
  const joins = new Map();
  const raidAlerts = new Map();
  const messages = new Map();

  function recent(list, cutoff) {
    return list.filter(item => item.at > cutoff);
  }

  function recordJoin(guildId, userId, metadata = {}) {
    const time = now();
    const list = recent(joins.get(guildId) || [], time - joinWindowMs);
    list.push({ userId, at: time });
    joins.set(guildId, list);
    const raid = list.length >= joinLimit;
    const lastAlert = raidAlerts.get(guildId) || 0;
    const shouldAlert = raid && (!lastAlert || time - lastAlert >= alertCooldownMs);
    if (shouldAlert) raidAlerts.set(guildId, time);
    return { count: list.length, raid, shouldAlert, bot: metadata.bot === true };
  }

  function inspectMessage(input = {}) {
    if (!input.guildId || !input.userId || input.bot || input.webhook) return { spam: false, reason: null };
    const time = now();
    const key = input.guildId + ':' + input.userId;
    const state = messages.get(key) || { times: [], contents: [] };
    state.times = recent(state.times, time - messageWindowMs);
    state.contents = recent(state.contents, time - duplicateWindowMs);
    const content = String(input.content || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 500);
    const mentionCount = Number(input.mentionCount || 0);
    if (mentionCount > mentionLimit) {
      messages.set(key, state);
      return { spam: true, reason: 'mentions' };
    }
    const duplicates = content ? state.contents.filter(item => item.content === content).length : 0;
    state.times.push({ at: time });
    if (content) state.contents.push({ at: time, content });
    messages.set(key, state);
    if (duplicates + 1 >= duplicateLimit) return { spam: true, reason: 'duplicate' };
    if (state.times.length > messageLimit) return { spam: true, reason: 'rate' };
    return { spam: false, reason: null };
  }

  function clearMember(guildId, userId) {
    messages.delete(guildId + ':' + userId);
  }

  return { recordJoin, inspectMessage, clearMember };
}

module.exports = { createAbuseGuard };
