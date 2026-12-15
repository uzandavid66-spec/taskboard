const path = require('node:path');
const express = require('express');
const { appPort, podName } = require('./config');
const pool = require('./db');
const tasks = require('./tasks');
const { version } = require('../package.json');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.get('/healthz', (req, res) => res.json({ status: 'ok' }));
app.get('/readyz', async (req, res) => {
  let timer;
  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Délai de préparation dépassé')), 2000);
      }),
    ]);
    res.json({ status: 'ready' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  } finally {
    clearTimeout(timer);
  }
});
app.get('/api/info', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ pod: podName, version });
});
app.use('/api/tasks', tasks);
app.use('/api', (req, res) => res.status(404).json({ erreur: 'Route introuvable' }));
app.use(express.static(path.join(__dirname, '../public')));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ erreur: 'JSON invalide' });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ erreur: 'Corps de requête trop volumineux' });
  }
  console.error('Échec de la requête', error.code || error.message);
  res.status(503).json({ erreur: 'Service temporairement indisponible' });
});

const server = app.listen(appPort, '0.0.0.0', () => {
  console.log(`TaskBoard écoute sur le port ${appPort}`);
});

function shutdown() {
  server.close(async () => {
    try {
      await pool.end();
    } catch (error) {
      console.error('Erreur à la fermeture de PostgreSQL', error.message);
      process.exitCode = 1;
    }
  });
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
