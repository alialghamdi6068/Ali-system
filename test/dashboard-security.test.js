'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRateLimiter, isSameOriginMutation } = require('../src/dashboard-security');

test('rate limiter allows the configured number of requests and blocks the next one', () => {
  const limiter = createRateLimiter({ limit: 2, windowMs: 1000 });
  assert.equal(limiter.check('client', 100).allowed, true);
  assert.equal(limiter.check('client', 200).allowed, true);
  const blocked = limiter.check('client', 300);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.resetAt, 1100);
});

test('rate limiter resets a client after its window expires', () => {
  const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
  assert.equal(limiter.check('client', 100).allowed, true);
  assert.equal(limiter.check('client', 1099).allowed, false);
  assert.equal(limiter.check('client', 1100).allowed, true);
});

test('same-origin mutation guard rejects cross-site fetch metadata', () => {
  assert.equal(isSameOriginMutation({ headers: { 'sec-fetch-site': 'cross-site' } }), false);
  assert.equal(isSameOriginMutation({ headers: { 'sec-fetch-site': 'same-origin' } }), true);
});

test('same-origin mutation guard compares Origin with the public request origin', () => {
  const request = origin => ({ headers: { origin, host: 'panel.example.com', 'x-forwarded-proto': 'https' }, socket: {} });
  assert.equal(isSameOriginMutation(request('https://panel.example.com')), true);
  assert.equal(isSameOriginMutation(request('https://attacker.example')), false);
  assert.equal(isSameOriginMutation(request('http://panel.example.com')), false);
});

test('same-origin mutation guard permits non-browser clients without origin metadata', () => {
  assert.equal(isSameOriginMutation({ headers: {}, socket: {} }), true);
});
