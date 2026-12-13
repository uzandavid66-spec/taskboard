const express = require('express');
const pool = require('./db');

const router = express.Router();
const fields = 'id, titre, terminee, date_creation';

router.param('id', (req, res, next, raw) => {
  const id = Number(raw);
  if (!/^\d+$/.test(raw) || id < 1 || id > 2147483647) {
    return res.status(400).json({ erreur: 'Identifiant invalide' });
  }
  req.taskId = id;
  next();
});

function sendTask(res, row) {
  return row ? res.json(row) : res.status(404).json({ erreur: 'Tâche introuvable' });
}

function taskInput(body, requireTitle) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { titre, terminee } = body;
  if (requireTitle && titre === undefined) return null;
  if (titre === undefined && terminee === undefined) return null;
  if (titre !== undefined && (typeof titre !== 'string' || !titre.trim() || titre.includes('\0') || [...titre.trim()].length > 255)) {
    return null;
  }
  if (terminee !== undefined && typeof terminee !== 'boolean') return null;
  return { titre: titre?.trim() ?? null, terminee: terminee ?? null };
}

router.get('/', async (req, res) => {
  const { rows } = await pool.query(`SELECT ${fields} FROM tasks ORDER BY id`);
  res.json(rows);
});

router.get('/:id', async (req, res) => {
  const { rows } = await pool.query(`SELECT ${fields} FROM tasks WHERE id = $1`, [req.taskId]);
  sendTask(res, rows[0]);
});

router.post('/', async (req, res) => {
  const task = taskInput(req.body, true);
  if (!task) return res.status(400).json({ erreur: 'Titre ou état invalide' });
  const { rows: [row] } = await pool.query(
    `INSERT INTO tasks (titre, terminee) VALUES ($1, $2) RETURNING ${fields}`,
    [task.titre, task.terminee ?? false],
  );
  res.location(`/api/tasks/${row.id}`).status(201).json(row);
});

async function updateTask(req, res) {
  const replace = req.method === 'PUT';
  const task = taskInput(req.body, replace);
  if (!task) return res.status(400).json({ erreur: 'Titre ou état invalide' });
  const { rows } = await pool.query(
    `UPDATE tasks SET titre = COALESCE($1, titre), terminee = COALESCE($2, terminee)
     WHERE id = $3 RETURNING ${fields}`,
    [task.titre, replace ? (task.terminee ?? false) : task.terminee, req.taskId],
  );
  sendTask(res, rows[0]);
}

router.put('/:id', updateTask);
router.patch('/:id', updateTask);

router.delete('/:id', async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM tasks WHERE id = $1', [req.taskId]);
  if (!rowCount) return res.status(404).json({ erreur: 'Tâche introuvable' });
  res.status(204).end();
});

module.exports = router;
