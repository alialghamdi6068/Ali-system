const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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


test('privileged commands declare default Discord permissions', () => {
  const byName = new Map(commands.map(command => [command.name, command]));
  for (const name of ['ban','kick','timeout','clear','slowmode','lock','unlock','embed','welcome','autorole','logs','config','ticketpanel','applicationpanel','giveaway','reroll','announce','role']) {
    assert.ok(byName.get(name).default_member_permissions, name + ' should have default member permissions');
  }
});

test('/announce remains a plain text channel announcement separate from /embed', () => {
  const byName = new Map(commands.map(command => [command.name, command]));
  const announce = byName.get('announce');
  assert.ok(announce);
  assert.deepEqual(announce.options.map(option => option.name), ['channel', 'message']);
  assert.equal(byName.has('say'), false);
  assert.ok(byName.has('embed'));
});

test('/dm supports exactly one user or one role recipient', () => {
  const dm = commands.find(command => command.name === 'dm');
  assert.ok(dm);
  assert.deepEqual(dm.options.map(option => option.name), ['message', 'user', 'role']);
});


test('/announce allows mentions and checks the bot mention permission', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.match(source, /allowedMentions:\{parse:\['users','roles','everyone'\]\}/);
  assert.match(source, /P\.MentionEveryone/);
  assert.doesNotMatch(source, /channel\.send\(\{content:message,allowedMentions:\{parse:\[\]\}\}\)/);
});

test('reroll accepts a Discord message link instead of asking users to copy an ID', () => {
  const reroll = commands.find(command => command.name === 'reroll');
  assert.ok(reroll);
  assert.equal(reroll.options[0].name, 'message');
  assert.match(reroll.options[0].description, /رابط رسالة السحب/);
});
