import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';

const name = 'taskboard-p1-' + randomUUID();
const password = randomUUID();
const app = fileURLToPath(new URL('./app/', import.meta.url));

function docker(args, input) {
  return execFileSync('docker', args, {
    input, encoding: 'utf8', env: { ...process.env, POSTGRES_PASSWORD: password },
  });
}

async function ready() {
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    try {
      docker(['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'taskboard']);
      return;
    } catch {
      await wait(500);
    }
  }
  throw new Error('PostgreSQL indisponible après 60 secondes');
}
let child;
let running = false;
async function req(path, expected, method = 'GET', body) {
  const started = performance.now();
  const response = await fetch('http://127.0.0.1:55301' + path, {
    method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(6000),
  });
  assert.equal(response.status, expected, method + ' ' + path);
  const elapsed = Math.round(performance.now() - started);
  console.log(method, path, response.status, elapsed + ' ms');
  if (path === '/readyz') assert.ok(elapsed < 2200);
  return response.status === 204 ? undefined :
    response.headers.get('content-type').includes('json') ? response.json() : response.text();
}

try {
  docker(['info', '--format', '{{.ServerVersion}} {{.OSType}}']);
  docker(['run', '-d', '--name', name, '-p', '127.0.0.1::5432',
    '-e', 'POSTGRES_USER=taskboard', '-e', 'POSTGRES_PASSWORD',
    'postgres:16-alpine']);
  running = true;
  const port = docker(['port', name, '5432/tcp']).trim().split(':').pop();
  await ready();
  const sql = await readFile(new URL('./db/init.sql', import.meta.url), 'utf8');
  docker(['exec', '-i', name, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'taskboard', '-d', 'postgres'], sql);
  console.log(docker(['exec', name, 'psql', '-XAt', '-U', 'taskboard', '-d', 'postgres', '-c', 'SHOW server_version']).trim());
  child = spawn(process.execPath, ['src/server.js'], {
    cwd: app, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, APP_PORT: '55301', DB_PORT: port, DB_HOST: '127.0.0.1',
      DB_NAME: 'postgres', DB_USER: 'taskboard', DB_PASSWORD: password, POD_NAME: 'web-recette' },
  });
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw new Error('Démarrage Node impossible'); }),
    wait(8000, null, { ref: false }).then(() => { throw new Error('Délai de démarrage Node'); }),
  ]);
  assert.match(await req('/', 200), /TaskBoard/);
  assert.match(await req('/board.js', 200), /taskRow/);
  assert.match(await req('/styles.css', 200), /font/);
  assert.equal((await req('/api/info', 200)).pod, 'web-recette');
  await req('/healthz', 200);
  await req('/readyz', 200);
  assert.equal((await req('/api/tasks', 200)).length, 3);
  const created = [];
  for (const titre of ['T3 – recette A', 'T3 – recette B', 'T3 – recette C']) {
    created.push(await req('/api/tasks', 201, 'POST', { titre }));
  }
  assert.deepEqual((await req('/api/tasks', 200)).slice(3), created);
  const item = '/api/tasks/' + created[0].id;
  assert.equal((await req(item, 200)).titre, created[0].titre);
  assert.equal((await req(item, 200, 'PATCH', { terminee: true })).terminee, true);
  assert.equal((await req(item, 200, 'PUT', { titre: 'Modifiée' })).titre, 'Modifiée');
  await req(item, 204, 'DELETE');
  await req(item, 404);
  await req('/api/tasks/invalid', 400);
  await req('/api/tasks', 400, 'POST', { titre: '   ' });
  const pid = child.pid;
  docker(['stop', name]);
  await req('/healthz', 200);
  await req('/readyz', 503);
  await req('/api/tasks', 503);
  docker(['start', name]);
  await ready();
  await req('/readyz', 200);
  assert.equal((await req('/api/tasks', 200)).length, 5);
  assert.equal(child.pid, pid);
  assert.equal(child.exitCode, null);
  console.log('CRUD, T3 local et équivalent T6 local validés. PID Node inchangé.');
} finally {
  if (child && child.exitCode === null) child.kill();
  if (running) docker(['rm', '-fv', name]);
}


