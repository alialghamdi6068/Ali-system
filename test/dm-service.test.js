'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sendDirectMessages } = require('../src/dm-service');

test('role DM sends to every selected member sequentially and reports totals', async () => {
  const events = [];
  const members = ['a','b','c'].map(id => ({ id, user: { send: async payload => events.push('send:'+id+':'+payload.content) } }));
  const result = await sendDirectMessages(members, 'Server update', { delayMs: 10, sleep: async ms => events.push('wait:'+ms) });
  assert.deepEqual(events, ['send:a:Server update','wait:10','send:b:Server update','wait:10','send:c:Server update']);
  assert.deepEqual(result, { total: 3, sent: 3, failed: 0 });
});

test('role DM continues after a member has disabled direct messages', async () => {
  const members = [
    { user: { send: async () => { throw new Error('Cannot send messages to this user'); } } },
    { user: { send: async () => {} } }
  ];
  const result = await sendDirectMessages(members, 'Notice', { delayMs: 0, sleep: async () => {} });
  assert.deepEqual(result, { total: 2, sent: 1, failed: 1 });
});

test('role DM does not wait after the final recipient', async () => {
  let waits = 0;
  const members = [{ user: { send: async () => {} } }];
  await sendDirectMessages(members, 'Notice', { delayMs: 500, sleep: async () => { waits++; } });
  assert.equal(waits, 0);
});
