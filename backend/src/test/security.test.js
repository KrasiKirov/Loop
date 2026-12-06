require('./setup');
const { test, describe } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const jwt = require('jsonwebtoken');
const { verifyAccessToken } = require('../auth/tokens');
const { sslConfig } = require('../db');

// Load tokens.js in a fresh process with exactly these env vars, and report whether it started.
function loadTokensWith(env) {
  const tokensPath = path.join(__dirname, '..', 'auth', 'tokens.js');
  const result = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(tokensPath)})`], {
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
  });
  return { ok: result.status === 0, stderr: result.stderr };
}

describe('access token signing', () => {
  test('rejects a token signed with a different algorithm, even with the right secret', () => {
    const token = jwt.sign({ sub: 7, username: 'bob' }, 'test-secret', { algorithm: 'HS512' });
    assert.throws(() => verifyAccessToken(token));
  });

  test('refuses to start without a secret when NODE_ENV is unset', () => {
    const { ok } = loadTokensWith({});
    assert.strictEqual(ok, false);
  });

  test('refuses to start without a secret on a non-dev NODE_ENV such as staging', () => {
    const { ok } = loadTokensWith({ NODE_ENV: 'staging' });
    assert.strictEqual(ok, false);
  });

  test('refuses the placeholder secret from .env.example in production', () => {
    const { ok } = loadTokensWith({ NODE_ENV: 'production', JWT_ACCESS_SECRET: 'change-me-in-production' });
    assert.strictEqual(ok, false);
  });

  test('still allows the dev fallback in development', () => {
    const { ok, stderr } = loadTokensWith({ NODE_ENV: 'development' });
    assert.strictEqual(ok, true, stderr);
  });

  test('starts in production with a real secret', () => {
    const { ok, stderr } = loadTokensWith({ NODE_ENV: 'production', JWT_ACCESS_SECRET: 'a'.repeat(64) });
    assert.strictEqual(ok, true, stderr);
  });
});

describe('database TLS', () => {
  test('no TLS unless DB_SSL=true', () => {
    assert.strictEqual(sslConfig({}), undefined);
  });

  test('DB_SSL=true keeps the current behaviour (encrypted, certificate not checked)', () => {
    assert.deepStrictEqual(sslConfig({ DB_SSL: 'true' }), { rejectUnauthorized: false });
  });

  test('DB_SSL_VERIFY=true checks the server certificate', () => {
    assert.deepStrictEqual(sslConfig({ DB_SSL: 'true', DB_SSL_VERIFY: 'true' }), { rejectUnauthorized: true });
  });

  test('DB_SSL_CA supplies a custom CA and turns verification on', () => {
    const ca = '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----';
    assert.deepStrictEqual(sslConfig({ DB_SSL: 'true', DB_SSL_CA: ca }), { rejectUnauthorized: true, ca });
  });
});
