const $ = (id) => document.getElementById(id);
let lists = [], items = [], current = null, filter = 'all';

async function api(method, url, body) {
  $('error').textContent = '';
  let res;
  try {
    res = await fetch('/api' + url, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'todo' },
      body: body && JSON.stringify(body),
    });
  } catch {
    $('error').textContent = 'Could not reach the server. Check your connection.';
    throw new Error('offline');
  }
  if (res.status === 401) { location.assign('/login'); throw new Error('signed out'); }
  const data = res.status === 204 ? null : await res.json();
  if (!res.ok) { $('error').textContent = data.error; throw new Error(data.error); }
  return data;
}

// textContent only, so user text is never parsed as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function render() {
  $('lists').replaceChildren(...lists.map((l) => el('li', {},
    el('button', {
      className: 'list' + (l.id === current ? ' active' : ''),
      onclick: () => select(l.id),
    }, el('span', { textContent: l.name }), el('span', { className: 'count', textContent: `${l.open} open` })))));

  const list = lists.find((l) => l.id === current);
  $('detail').hidden = !list;
  $('empty').hidden = !!list;
  $('empty').textContent = lists.length ? 'Choose a list.' : 'Create a list to get started.';
  if (!list) return;
  $('title').textContent = list.name;
  document.querySelectorAll('[data-filter]').forEach((b) =>
    b.setAttribute('aria-pressed', b.dataset.filter === filter));

  const shown = items.filter((i) => filter === 'all' || i.done === (filter === 'done'))
    .sort((a, b) => a.done - b.done || a.id - b.id);
  $('items').replaceChildren(...shown.map((i) => el('li', { className: i.done ? 'item done' : 'item' },
    el('label', {},
      el('input', { type: 'checkbox', checked: i.done, onchange: (e) => update(i, { done: e.target.checked }) }),
      el('span', { textContent: i.text })),
    el('button', { textContent: 'Edit', ariaLabel: `Edit ${i.text}`, onclick: () => {
      const text = prompt('Edit item', i.text);
      if (text !== null) update(i, { text });
    } }),
    el('button', { textContent: 'Delete', className: 'danger', ariaLabel: `Delete ${i.text}`, onclick: async () => {
      await api('DELETE', `/items/${i.id}`);
      items = items.filter((x) => x.id !== i.id);
      recount();
    } }))));
}

function recount() {
  const list = lists.find((l) => l.id === current);
  if (list) list.open = items.filter((i) => !i.done).length;
  render();
}

async function update(item, change) {
  try { Object.assign(item, await api('PATCH', `/items/${item.id}`, change)); }
  finally { recount(); }
}

async function select(id) {
  current = id;
  items = [];
  render();
  const loaded = await api('GET', `/lists/${id}/items`);
  if (current !== id) return;
  items = loaded;
  recount();
}

$('new-list').onsubmit = async (e) => {
  e.preventDefault();
  const list = await api('POST', '/lists', { name: $('list-name').value });
  lists.push(list);
  $('list-name').value = '';
  select(list.id);
};

$('new-item').onsubmit = async (e) => {
  e.preventDefault();
  const id = current;
  const item = await api('POST', `/lists/${id}/items`, { text: $('item-text').value });
  if (current !== id) return;
  items.push(item);
  $('item-text').value = '';
  if (filter === 'done') filter = 'all';
  recount();
};

$('rename').onclick = async () => {
  const list = lists.find((l) => l.id === current);
  const name = prompt('Rename list', list.name);
  if (name === null) return;
  Object.assign(list, await api('PATCH', `/lists/${list.id}`, { name }));
  render();
};

$('remove').onclick = async () => {
  const list = lists.find((l) => l.id === current);
  if (!confirm(`Delete "${list.name}" and all its items?`)) return;
  await api('DELETE', `/lists/${list.id}`);
  lists = lists.filter((l) => l !== list);
  current = null;
  render();
  if (lists.length) select(lists[0].id);
};

$('clear').onclick = async () => {
  if (!items.some((i) => i.done) || !confirm('Delete all completed items?')) return;
  await api('DELETE', `/lists/${current}/completed`);
  items = items.filter((i) => !i.done);
  recount();
};

document.querySelectorAll('[data-filter]').forEach((b) => {
  b.onclick = () => { filter = b.dataset.filter; render(); };
});

$('logout').onclick = async () => { await api('POST', '/logout'); location.assign('/login'); };

// Re-check the session when the page is restored with the Back button.
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

(async () => {
  $('who').textContent = (await api('GET', '/me')).email;
  lists = await api('GET', '/lists');
  render();
  if (lists.length) select(lists[0].id);
})();
