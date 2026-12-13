const { Pool } = require('pg');
const { db } = require('./config');

const pool = new Pool(db);
pool.on('error', (error) => {
  console.error('Connexion PostgreSQL inactive perdue', error.code || error.message);
});

module.exports = pool;
