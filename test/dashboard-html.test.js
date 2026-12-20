'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('dashboard inline scripts parse without syntax errors', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]).filter(source => source.trim());
  assert.ok(scripts.length > 0, 'dashboard should contain an inline script');
  for (const source of scripts) assert.doesNotThrow(() => new vm.Script(source));
});

test('dashboard explains global settings and guild-specific resources', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');
  assert.match(html, /موحدة لكل السيرفرات/);
  assert.match(html, /موارد خاصة بالسيرفر المحدد/);
  assert.match(html, /id="ticketcategory"/);
  assert.match(html, /id="ticketstaff"/);
});

test('dashboard exposes real controls for every implemented bot system', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');
  for (const id of ['moderation-action','run-moderation','ticket-list','giveaway-list','suggestions-list','applications-list','announce-message','send-announce','tickets_enabled','giveaways_enabled','suggestions_enabled','applications_enabled','ticket_closed_title','giveaway_description','application_panel_title']) {
    assert.match(html, new RegExp('id="' + id + '"'), 'missing dashboard control: ' + id);
  }
});

test('dashboard includes a global slash command control panel', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');
  assert.match(html, /id="commands-center"/);
  assert.match(html, /id="command-list"/);
  assert.match(html, /id="save-commands"/);
});
