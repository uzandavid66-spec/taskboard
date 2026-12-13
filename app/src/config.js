const required = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'APP_PORT'];
const missing = required.filter((name) => !process.env[name]?.trim());
if (missing.length) {
  throw new Error(`Variables d’environnement manquantes : ${missing.join(', ')}`);
}

function port(name) {
  const value = Number(process.env[name]);
  if (!/^\d+$/.test(process.env[name]) || value < 1 || value > 65535) {
    throw new Error(`Port invalide : ${name}`);
  }
  return value;
}

module.exports = {
  appPort: port('APP_PORT'),
  podName: process.env.POD_NAME || process.env.HOSTNAME || require('node:os').hostname(),
  db: {
    host: process.env.DB_HOST,
    port: port('DB_PORT'),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectionTimeoutMillis: 1000,
    query_timeout: 1500,
    statement_timeout: 1500,
  },
};
