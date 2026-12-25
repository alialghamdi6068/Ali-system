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
  const maxTrackedGuilds = Math.max(1, options.maxTrackedGuilds ?? 500);
  const maxTrackedMembers = Math.max(1, options.maxTrackedMembers ?? 10000);
  const spamAlertCooldownMs = options.spamAlertCooldownMs ?? 30000;
  const joins = new Map();
  const raidAlerts = new Map();
  const spamAlerts = new Map();
  const messages = new Map();
  let lastPruneAt = 0;

  function recent(list, cutoff) {
    return list.filter(item => item.at > cutoff);
  }

  function makeRoom(map, key, limit) {
    if (map.has(key) || map.size < limit) return;
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }

  function pruneExpired(time) {
    // Avoid scanning every tracked member on every incoming message.
    if (time - lastPruneAt < 5000) return;
    lastPruneAt = time;
    for (const [guildId, activity] of joins) {
      const active = recent(activity, time - joinWindowMs);
      if (active.length) joins.set(guildId, active);
      else joins.delete(guildId);
    }
    for (const [key, state] of messages) {
      state.times = recent(state.times, time - messageWindowMs);
      state.contents = recent(state.contents, time - duplicateWindowMs);
      if (!state.times.length && !state.contents.length) messages.delete(key);
    }
    for (const [guildId, lastAlert] of raidAlerts) {
      if (time - lastAlert >= alertCooldownMs * 2 && !joins.has(guildId)) raidAlerts.delete(guildId);
    }
    for (const [key, lastAlert] of spamAlerts) {
      if (time - lastAlert >= spamAlertCooldownMs * 2) spamAlerts.delete(key);
    }
  }

  function spamResult(key, reason, time) {
    const lastAlert = spamAlerts.get(key);
    const shouldAlert = lastAlert === undefined || time - lastAlert >= spamAlertCooldownMs;
    if (shouldAlert) spamAlerts.set(key, time);
    return { spam: true, reason, shouldAlert };
  }

  function recordJoin(guildId, userId, metadata = {}) {
    if (!guildId || !userId) return { count: 0, raid: false, shouldAlert: false, bot: metadata.bot === true };
    const time = now();
    pruneExpired(time);
    makeRoom(joins, guildId, maxTrackedGuilds);
    const list = recent(joins.get(guildId) || [], time - joinWindowMs);
    list.push({ userId, at: time });
    joins.set(guildId, list);
    const raid = list.length >= joinLimit;
    const lastAlert = raidAlerts.get(guildId) || 0;
    const shouldAlert = raid && (!lastAlert || time - lastAlert >= alertCooldownMs);
    if (shouldAlert) {
      makeRoom(raidAlerts, guildId, maxTrackedGuilds);
      raidAlerts.set(guildId, time);
    }
    return { count: list.length, raid, shouldAlert, bot: metadata.bot === true };
  }

  function inspectMessage(input = {}) {
    if (!input.guildId || !input.userId || input.bot || input.webhook) return { spam: false, reason: null };
    const time = now();
    pruneExpired(time);
    const key = input.guildId + ':' + input.userId;
    makeRoom(messages, key, maxTrackedMembers);
    const state = messages.get(key) || { times: [], contents: [] };
    state.times = recent(state.times, time - messageWindowMs);
    state.contents = recent(state.contents, time - duplicateWindowMs);
    const content = String(input.content || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 500);
    const mentionCount = Number.isFinite(Number(input.mentionCount)) ? Math.max(0, Number(input.mentionCount)) : 0;
    if (mentionCount > mentionLimit) {
      messages.set(key, state);
      return spamResult(key, 'mentions', time);
    }
    const duplicates = content ? state.contents.filter(item => item.content === content).length : 0;
    state.times.push({ at: time });
    if (content) state.contents.push({ at: time, content });
    messages.set(key, state);
    if (duplicates + 1 >= duplicateLimit) return spamResult(key, 'duplicate', time);
    if (state.times.length > messageLimit) return spamResult(key, 'rate', time);
    return { spam: false, reason: null };
  }

  function clearMember(guildId, userId) {
    const key = guildId + ':' + userId;
    messages.delete(key);
    spamAlerts.delete(key);
  }

  function clearGuild(guildId) {
    joins.delete(guildId);
    raidAlerts.delete(guildId);
    for (const key of messages.keys()) {
      if (key.startsWith(guildId + ':')) messages.delete(key);
    }
    for (const key of spamAlerts.keys()) {
      if (key.startsWith(guildId + ':')) spamAlerts.delete(key);
    }
  }

  function getStats() {
    return { trackedGuilds: joins.size, trackedMembers: messages.size };
  }

  return { recordJoin, inspectMessage, clearMember, clearGuild, getStats };
}

module.exports = { createAbuseGuard };
