const { Pool } = require('pg');

// TLS settings for the database connection.
// - DB_SSL=true: encrypt (managed Postgres like Render, Neon, Supabase needs this).
//   Off for local dev, which uses trust auth without TLS.
// - DB_SSL_VERIFY=true: also check the server's certificate, so a machine in the
//   middle can't pose as the database. Recommended in production.
// - DB_SSL_CA: PEM of a custom CA to trust (implies verification), for providers
//   whose certificate isn't signed by a public CA.
function sslConfig(env = process.env) {
  if (env.DB_SSL !== 'true') return undefined;
  if (env.DB_SSL_CA) return { rejectUnauthorized: true, ca: env.DB_SSL_CA };
  return { rejectUnauthorized: env.DB_SSL_VERIFY === 'true' };
}

const ssl = sslConfig();
const base = {
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'adaptive_learning',
  ...(ssl ? { ssl } : {}),
};

const authPool = new Pool({
  ...base,
  user: process.env.DB_AUTH_USER || 'app_auth',
  password: process.env.DB_AUTH_PASSWORD || '',
});

const userPool = new Pool({
  ...base,
  user: process.env.DB_APP_USER || 'app_user',
  password: process.env.DB_APP_PASSWORD || '',
});

async function withUserContext(userId, fn) {
  const client = await userPool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { authPool, userPool, withUserContext, sslConfig };
