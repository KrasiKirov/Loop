const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { authPool } = require('../db');

// The built-in fallback secret is public (it's in this repo), so it is only
// allowed when NODE_ENV explicitly says this is a local dev or test run.
// Anything else, including an unset NODE_ENV, must provide a real secret.
const DEV_ENVS = ['development', 'test'];
const PLACEHOLDER_SECRETS = ['change-me-in-production'];
const ACCESS_SECRET = (() => {
  const secret = process.env.JWT_ACCESS_SECRET;
  const env = process.env.NODE_ENV;
  if (secret) {
    if (env === 'production' && PLACEHOLDER_SECRETS.includes(secret)) {
      throw new Error('JWT_ACCESS_SECRET is still the .env.example placeholder; set a real secret');
    }
    return secret;
  }
  if (DEV_ENVS.includes(env)) return 'dev-insecure-secret';
  throw new Error('JWT_ACCESS_SECRET must be set (or NODE_ENV=development for local dev)');
})();
const ACCESS_ALGORITHM = 'HS256';
const ACCESS_TTL = '15m';
const REFRESH_TTL_DAYS = 30;

const signAccessToken = (user) =>
  jwt.sign({ sub: user.id, username: user.username }, ACCESS_SECRET, { algorithm: ACCESS_ALGORITHM, expiresIn: ACCESS_TTL });

const verifyAccessToken = (token) => jwt.verify(token, ACCESS_SECRET, { algorithms: [ACCESS_ALGORITHM] });

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const createRefreshToken = async (userId) => {
  const raw = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
  await authPool.query(
    'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
    [userId, hashToken(raw), expiresAt]
  );
  return raw;
};

const fail = (code) => {
  const e = new Error(code);
  e.code = code;
  return e;
};

// Validate + rotate a refresh token. Returns { userId, newRefreshToken }.
// Throws Error with .code of INVALID | EXPIRED | REUSE.
//
// Rotation is atomic: a single conditional UPDATE flips revoked FALSE->TRUE, so
// under concurrent use of the same token exactly one caller can claim it (the
// row lock serializes them). The loser falls through to the diagnostic path and
// is treated as reuse — closing the check-then-act (TOCTOU) race.
const rotateRefreshToken = async (raw) => {
  const tokenHash = hashToken(raw);

  const claim = await authPool.query(
    `UPDATE refresh_tokens SET revoked = TRUE
       WHERE token_hash = $1 AND revoked = FALSE AND expires_at > NOW()
       RETURNING user_id`,
    [tokenHash]
  );

  if (claim.rows.length === 1) {
    const userId = claim.rows[0].user_id;
    const newRefreshToken = await createRefreshToken(userId);
    return { userId, newRefreshToken };
  }

  // Claim failed — determine why for correct error semantics + reuse detection.
  const { rows } = await authPool.query('SELECT * FROM refresh_tokens WHERE token_hash = $1', [tokenHash]);
  const row = rows[0];
  if (!row) throw fail('INVALID');
  if (new Date(row.expires_at) < new Date()) throw fail('EXPIRED');
  // Row exists, not expired, but already revoked => reuse (or lost the race). Revoke the family.
  await authPool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1', [row.user_id]);
  throw fail('REUSE');
};

const revokeRefreshToken = async (raw) => {
  await authPool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE token_hash = $1', [hashToken(raw)]);
};

module.exports = {
  signAccessToken, verifyAccessToken,
  createRefreshToken, rotateRefreshToken, revokeRefreshToken, hashToken,
};
