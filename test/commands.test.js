const test = require('node:test');
const assert = require('node:assert/strict');
const commands = require('../src/commands');

test('slash command definitions are valid and uniquely named', () => {
  assert.ok(Array.isArray(commands));
  assert.ok(commands.length > 0);

  const names = commands.map(command => command.name);
  assert.equal(new Set(names).size, names.length, 'slash command names must be unique');

  for (const command of commands) {
    assert.match(command.name, /^[a-z0-9_-]{1,32}$/);
    assert.equal(typeof command.description, 'string');
    assert.ok(command.description.length > 0 && command.description.length <= 100);
    assert.ok(Array.isArray(command.options));
  }
});


test('ticket numbers use bold sans-serif Unicode digits', () => {
  const { formatTicketNumber } = require('../src/utils');
  assert.equal(formatTicketNumber(12), '𝟭𝟮');
  assert.equal(formatTicketNumber(304), '𝟯𝟬𝟰');
});
