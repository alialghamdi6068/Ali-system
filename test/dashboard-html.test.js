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
