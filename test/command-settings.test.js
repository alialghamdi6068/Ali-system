'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeDisabledCommands } = require('../src/command-settings');

const allowed = ['help','dm','ban','ticketpanel'];

test('command settings normalize unique allowed command names', () => {
  assert.deepEqual(normalizeDisabledCommands('["dm","ban","dm"]', allowed), ['dm','ban']);
  assert.deepEqual(normalizeDisabledCommands([], allowed), []);
});

test('command settings reject invalid JSON, unknown commands and non-array values', () => {
  assert.throws(() => normalizeDisabledCommands('{bad json', allowed), /JSON/);
  assert.throws(() => normalizeDisabledCommands('["unknown"]', allowed), /غير معروف/);
  assert.throws(() => normalizeDisabledCommands('{"dm":true}', allowed), /مصفوفة/);
});
