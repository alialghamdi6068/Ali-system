'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAbuseGuard } = require('../src/abuse-guard');

test('detects a join burst and rate-limits repeated raid alerts', () => {
  let now = 1000;
  const guard = createAbuseGuard({ now: () => now, joinLimit: 3, joinWindowMs: 10000, alertCooldownMs: 5000 });
  assert.equal(guard.recordJoin('guild', 'one').raid, false);
  assert.equal(guard.recordJoin('guild', 'two').raid, false);
  assert.deepEqual(guard.recordJoin('guild', 'three'), { count: 3, raid: true, shouldAlert: true, bot: false });
  now += 1000;
  assert.equal(guard.recordJoin('guild', 'four').shouldAlert, false);
  now += 5000;
  assert.equal(guard.recordJoin('guild', 'five').shouldAlert, true);
});

test('identifies bot accounts joining without automatically punishing them', () => {
  const guard = createAbuseGuard();
  assert.deepEqual(guard.recordJoin('guild', 'bot-user', { bot: true }), {
    count: 1, raid: false, shouldAlert: false, bot: true
  });
});

test('detects repeated-message and rapid-message spam per guild member', () => {
  let now = 1000;
  const guard = createAbuseGuard({ now: () => now, messageLimit: 2, messageWindowMs: 5000, duplicateLimit: 2 });
  assert.equal(guard.inspectMessage({ guildId: 'g', userId: 'u', content: 'hello' }).spam, false);
  now += 100;
  assert.equal(guard.inspectMessage({ guildId: 'g', userId: 'u', content: 'hello' }).reason, 'duplicate');
  now += 100;
  assert.equal(guard.inspectMessage({ guildId: 'g', userId: 'u', content: 'another' }).reason, 'rate');
});

test('normalizes repeated whitespace before duplicate-message detection', () => {
  let now = 1000;
  const guard = createAbuseGuard({ now: () => now, duplicateLimit: 2 });
  assert.equal(guard.inspectMessage({ guildId: 'g', userId: 'u', content: 'hello    world' }).spam, false);
  now += 100;
  assert.deepEqual(guard.inspectMessage({ guildId: 'g', userId: 'u', content: 'hello\tworld' }), { spam: true, reason: 'duplicate', shouldAlert: true });
});

test('flags excessive mentions and ignores bots, webhooks, and other guilds', () => {
  const guard = createAbuseGuard({ mentionLimit: 3 });
  assert.equal(guard.inspectMessage({ guildId: 'g', userId: 'u', content: 'ping', mentionCount: 4 }).reason, 'mentions');
  assert.equal(guard.inspectMessage({ guildId: 'g', userId: 'bot', content: 'x', bot: true }).spam, false);
  assert.equal(guard.inspectMessage({ guildId: 'g', userId: 'hook', content: 'x', webhook: true }).spam, false);
  assert.equal(guard.inspectMessage({ guildId: 'other', userId: 'u', content: 'hello' }).spam, false);
});

test('prunes expired activity and can clear one guild member state', () => {
  let now = 1000;
  const guard = createAbuseGuard({ now: () => now, messageLimit: 1, messageWindowMs: 1000 });
  guard.inspectMessage({ guildId: 'g', userId: 'u', content: 'first' });
  now += 1001;
  assert.equal(guard.inspectMessage({ guildId: 'g', userId: 'u', content: 'second' }).spam, false);
  guard.clearMember('g', 'u');
  assert.equal(guard.inspectMessage({ guildId: 'g', userId: 'u', content: 'third' }).spam, false);
});

test('bounds retained guild and member activity state', () => {
  const guard = createAbuseGuard({ maxTrackedGuilds: 2, maxTrackedMembers: 2 });
  guard.recordJoin('g1', 'u1');
  guard.recordJoin('g2', 'u2');
  guard.recordJoin('g3', 'u3');
  assert.deepEqual(guard.getStats(), { trackedGuilds: 2, trackedMembers: 0 });
  guard.inspectMessage({ guildId: 'g2', userId: 'u2', content: 'one' });
  guard.inspectMessage({ guildId: 'g2', userId: 'u3', content: 'two' });
  guard.inspectMessage({ guildId: 'g2', userId: 'u4', content: 'three' });
  assert.deepEqual(guard.getStats(), { trackedGuilds: 2, trackedMembers: 2 });
});

test('clears all abuse activity for a guild', () => {
  const guard = createAbuseGuard();
  guard.recordJoin('g1', 'u1');
  guard.inspectMessage({ guildId: 'g1', userId: 'u1', content: 'hello' });
  guard.clearGuild('g1');
  assert.deepEqual(guard.getStats(), { trackedGuilds: 0, trackedMembers: 0 });
});
