const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowedCorsOrigin } = require('../dist/security/cors-origin.js');

const TRUSTED = 'https://app.hookd.example';

test('CORS accepts only an exact configured browser origin', () => {
  assert.equal(isAllowedCorsOrigin(TRUSTED, [TRUSTED]), true);
});

test('CORS rejects unlisted origins even when credentials are enabled', () => {
  assert.equal(isAllowedCorsOrigin('https://attacker.example', [TRUSTED]), false);
});

test('CORS rejects opaque, malformed and non-origin URL values', () => {
  for (const origin of ['null', 'not-a-url', 'https://app.hookd.example/path', 'https://app.hookd.example.evil.test']) {
    assert.equal(isAllowedCorsOrigin(origin, [TRUSTED]), false, origin);
  }
});

test('CORS does not grant browser access when no trusted origins are configured', () => {
  assert.equal(isAllowedCorsOrigin('https://app.hookd.example', []), false);
});

test('requests without an Origin header remain compatible with non-browser clients', () => {
  assert.equal(isAllowedCorsOrigin(undefined, []), true);
});
