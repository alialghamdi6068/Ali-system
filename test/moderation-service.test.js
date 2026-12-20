'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { executeModerationAction } = require('../src/moderation-service');
const { PermissionFlagsBits } = require('discord.js');

function fixture() {
  const calls = [];
  const target = {
    id: '11111111111111111', bannable: true, kickable: true, moderatable: true,
    ban: async options => calls.push(['ban', options]),
    kick: async reason => calls.push(['kick', reason]),
    timeout: async (duration, reason) => calls.push(['timeout', duration, reason]),
    roles: { add: async role => calls.push(['role-add', role.id]), remove: async role => calls.push(['role-remove', role.id]) }
  };
  const channel = {
    id: '22222222222222222', isTextBased: () => true,
    bulkDelete: async (amount, filter) => { calls.push(['clear', amount, filter]); return { size: amount }; },
    setRateLimitPerUser: async seconds => calls.push(['slowmode', seconds]),
    permissionOverwrites: { edit: async (role, value) => calls.push(['lock', role.id, value.SendMessages]) }
  };
  const role = { id: '33333333333333333' };
  const guild = {
    id: '44444444444444444',
    members: { me: { permissions: { has: () => true } }, fetch: async id => id === target.id ? target : null },
    channels: { fetch: async id => id === channel.id ? channel : null },
    roles: { everyone: { id: '44444444444444444' }, fetch: async id => id === role.id ? role : null }
  };
  return { guild, calls, target, channel, role };
}

test('moderation service performs bannable member actions and records the requested reason', async () => {
  const { guild, calls } = fixture();
  await executeModerationAction({ guild, action: 'ban', userId: '11111111111111111', reason: 'rule violation' });
  assert.deepEqual(calls, [['ban', { reason: 'rule violation' }]]);
});

test('moderation service rejects members the bot cannot moderate', async () => {
  const { guild, target, calls } = fixture();
  target.bannable = false;
  await assert.rejects(executeModerationAction({ guild, action: 'ban', userId: target.id }), /رتبة البوت/);
  assert.deepEqual(calls, []);
});

test('moderation service validates timeout range and converts minutes to milliseconds', async () => {
  const { guild, calls } = fixture();
  await assert.rejects(executeModerationAction({ guild, action: 'timeout', userId: '11111111111111111', minutes: 0 }), /المدة/);
  await executeModerationAction({ guild, action: 'timeout', userId: '11111111111111111', minutes: 15, reason: 'spam' });
  assert.deepEqual(calls, [['timeout', 900000, 'spam']]);
});

test('moderation service validates bulk delete and rejects non-text channels', async () => {
  const { guild, channel, calls } = fixture();
  await assert.rejects(executeModerationAction({ guild, action: 'clear', channelId: channel.id, amount: 101 }), /1 و100/);
  channel.isTextBased = () => false;
  await assert.rejects(executeModerationAction({ guild, action: 'clear', channelId: channel.id, amount: 10 }), /روم نصي/);
  assert.deepEqual(calls, []);
});

test('moderation service executes channel slowmode and lock actions', async () => {
  const { guild, channel, calls } = fixture();
  await executeModerationAction({ guild, action: 'slowmode', channelId: channel.id, seconds: 30 });
  await executeModerationAction({ guild, action: 'lock', channelId: channel.id });
  assert.deepEqual(calls, [['slowmode', 30], ['lock', '44444444444444444', false]]);
});

test('moderation service assigns and removes only an existing editable role', async () => {
  const { guild, calls } = fixture();
  await executeModerationAction({ guild, action: 'role-add', userId: '11111111111111111', roleId: '33333333333333333' });
  await executeModerationAction({ guild, action: 'role-remove', userId: '11111111111111111', roleId: '33333333333333333' });
  assert.deepEqual(calls, [['role-add', '33333333333333333'], ['role-remove', '33333333333333333']]);
});
