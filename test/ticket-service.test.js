'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTicketChannel } = require('../src/ticket-service');

test('ticket record is persisted only after channel creation and first message succeed', async () => {
  const events = [];
  const channel = { id: '123', delete: async () => events.push('delete') };
  const result = await createTicketChannel({
    createChannel: async () => { events.push('create'); return channel; },
    sendInitialMessage: async created => { assert.equal(created, channel); events.push('message'); },
    persist: async created => { assert.equal(created, channel); events.push('persist'); }
  });
  assert.equal(result, channel);
  assert.deepEqual(events, ['create', 'message', 'persist']);
});

test('ticket setup removes a channel if its first message fails and never persists it', async () => {
  const events = [];
  const channel = { id: '123', delete: async () => events.push('delete') };
  await assert.rejects(createTicketChannel({
    createChannel: async () => { events.push('create'); return channel; },
    sendInitialMessage: async () => { events.push('message'); throw new Error('Missing Permissions'); },
    persist: async () => events.push('persist')
  }), /Missing Permissions/);
  assert.deepEqual(events, ['create', 'message', 'delete']);
});

test('ticket setup removes a channel if database persistence fails', async () => {
  const events = [];
  const channel = { id: '123', delete: async () => events.push('delete') };
  await assert.rejects(createTicketChannel({
    createChannel: async () => channel,
    sendInitialMessage: async () => events.push('message'),
    persist: async () => { events.push('persist'); throw new Error('database unavailable'); }
  }), /database unavailable/);
  assert.deepEqual(events, ['message', 'persist', 'delete']);
});

test('ticket permission preflight identifies missing permissions and role hierarchy', () => {
  const { getTicketPermissionProblem } = require('../src/ticket-service');
  assert.equal(getTicketPermissionProblem({ canManageChannels: false, canManageRoles: true, botRoleAboveStaff: true }), 'Manage Channels');
  assert.equal(getTicketPermissionProblem({ canManageChannels: true, canManageRoles: false, botRoleAboveStaff: true }), 'Manage Roles');
  assert.equal(getTicketPermissionProblem({ canManageChannels: true, canManageRoles: true, botRoleAboveStaff: false }), 'role hierarchy');
  assert.equal(getTicketPermissionProblem({ canManageChannels: true, canManageRoles: true, botRoleAboveStaff: true }), null);
});
