const form = document.querySelector('#create');
const title = document.querySelector('#titre');
const list = document.querySelector('#tasks');
const status = document.querySelector('#status');

async function request(url, method = 'GET', body) {
  const options = { method };
  if (body !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(url, options);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.erreur || 'Requête impossible');
  }
  return response.status === 204 ? undefined : response.json();
}

function taskRow(task) {
  const row = document.createElement('li');
  const label = document.createElement('label');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = task.terminee;
  const name = document.createElement('span');
  name.textContent = task.titre;
  label.append(checkbox, name);

  const remove = document.createElement('button');
  remove.textContent = 'Supprimer';
  remove.setAttribute('aria-label', `Supprimer « ${task.titre} »`);
  row.append(label, remove);

  async function change(method, body) {
    checkbox.disabled = remove.disabled = true;
    try {
      const updated = await request(`/api/tasks/${task.id}`, method, body);
      if (updated) {
        task.terminee = updated.terminee;
        status.textContent = 'Tâche mise à jour.';
      } else {
        row.remove();
        title.focus();
        status.textContent = 'Tâche supprimée.';
      }
    } catch (error) {
      checkbox.checked = task.terminee;
      status.textContent = error.message;
    } finally {
      checkbox.disabled = remove.disabled = false;
    }
  }

  checkbox.addEventListener('change', () => change('PATCH', { terminee: checkbox.checked }));
  remove.addEventListener('click', () => change('DELETE'));
  return row;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  title.readOnly = button.disabled = true;
  try {
    const task = await request('/api/tasks', 'POST', { titre: title.value });
    list.append(taskRow(task));
    form.reset();
    status.textContent = 'Tâche ajoutée.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    title.readOnly = button.disabled = false;
    title.focus();
  }
});

const add = form.querySelector('button');
add.disabled = true;
request('/api/tasks').then((tasks) => {
  list.replaceChildren(...tasks.map(taskRow));
  if (!tasks.length) status.textContent = 'Aucune tâche.';
}).catch((error) => {
  status.textContent = `${error.message}. Rechargez la page pour réessayer.`;
}).finally(() => { add.disabled = false; });

const pod = document.querySelector('#pod');
request('/api/info').then((info) => { pod.textContent = `${info.pod} · v${info.version}`; })
  .catch(() => { pod.textContent = 'indisponible'; });
