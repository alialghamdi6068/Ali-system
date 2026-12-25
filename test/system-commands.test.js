'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { getEnabledCommands, SYSTEM_DASHBOARD_PAGES } = require('../src/system-commands');

const commands = ['help','config','giveaway','reroll','ticketpanel','ticketdelete','suggest','applicationpanel','ban','userinfo','rank','leaderboard'];

test('disabled giveaway removes both giveaway slash commands but keeps unrelated commands', () => {
  const enabled = getEnabledCommands(commands, { giveaways_enabled: 'false' });
  assert.deepEqual(enabled, ['help','config','ticketpanel','ticketdelete','suggest','applicationpanel','ban','userinfo','rank','leaderboard']);
});

test('re-enabling giveaway restores its commands without changing saved settings', () => {
  assert.deepEqual(getEnabledCommands(commands, { giveaways_enabled: 'true' }).filter(name => ['giveaway','reroll'].includes(name)), ['giveaway','reroll']);
  assert.deepEqual(getEnabledCommands(commands, {}).filter(name => ['giveaway','reroll'].includes(name)), ['giveaway','reroll']);
});

test('each disabled system maps to its dashboard page for conditional navigation', () => {
  assert.equal(SYSTEM_DASHBOARD_PAGES.giveaways_enabled, 'giveaways');
  assert.equal(SYSTEM_DASHBOARD_PAGES.tickets_enabled, 'tickets');
  assert.equal(SYSTEM_DASHBOARD_PAGES.suggestions_enabled, 'suggestions-center');
  assert.equal(SYSTEM_DASHBOARD_PAGES.applications_enabled, 'applications-center');
});
test('disabling leveling removes rank and leaderboard commands together', () => {
  const enabled = getEnabledCommands(commands, { levels_enabled: 'false' });
  assert.equal(enabled.includes('rank'), false);
  assert.equal(enabled.includes('leaderboard'), false);
  assert.equal(SYSTEM_DASHBOARD_PAGES.levels_enabled, 'leveling');
});
