'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'src', 'dashboard.js'), 'utf8');

test('public homepage introduces Qevora and offers Discord OAuth sign-in', () => {
  const home = fs.readFileSync(path.join(root, 'dashboard', 'home.html'), 'utf8');
  assert.match(home, /𝗤𝗲𝘃𝗼𝗿𝗮/);
  assert.match(home, /href="\/auth\/discord"/);
  assert.match(home, /@keyframes/);
  assert.match(home, /prefers-reduced-motion/);
  assert.match(home, /id="login-action"/);
  assert.match(home, /id="dashboard-action"/);
});

test('homepage and authenticated dashboard have separate routes', () => {
  assert.match(server, /url\.pathname==='\/dashboard'/);
  assert.match(server, /url\.pathname==='\/'/);
  assert.match(server, /path\.join\(publicDir,'home\.html'\)/);
  assert.match(server, /path\.join\(publicDir,'index\.html'\)/);
  assert.match(server, /location:'\/dashboard'/);
});

test('homepage only reveals dashboard link after server confirms an active session', () => {
  const home = fs.readFileSync(path.join(root, 'dashboard', 'home.html'), 'utf8');
  assert.match(home, /fetch\('\/api\/state'/);
  assert.match(home, /dashboard-action/);
  assert.match(home, /auth_error/);
});

test('Qevora uses the uploaded brand logo and wide social preview image', () => {
  const home = fs.readFileSync(path.join(root, 'dashboard', 'home.html'), 'utf8');
  assert.match(home, /property="og:image" content="http:\/\/92\.6\.87\.12:1748\/social-banner\.jpg"/);
  assert.match(home, /name="twitter:image" content="http:\/\/92\.6\.87\.12:1748\/social-banner\.jpg"/);
  assert.match(home, /src="\/brand\.jpg"/);
  assert.match(server, /'\/brand\.jpg':'1797938608796\.jpg'/);
  assert.match(server, /'\/social-banner\.jpg':'1797938795405\.jpg'/);
});
