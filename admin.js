const $ = selector => document.querySelector(selector);
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const areas = ['Material', 'Espaço', 'Equipamento', 'Serviços'];
const key = 'robocep-management-v1';
const fresh = () => ({ resources: RobocepData.initial(CATALOG), requests: [], deleted: [] });
let state = fresh();
try {
  const stored = JSON.parse(localStorage.getItem(key));
  if (stored && Array.isArray(stored.resources) && Array.isArray(stored.requests) && Array.isArray(stored.deleted)) state = stored;
} catch {}
function message(text) { $('#message').textContent = text; }
function save() {
  try { localStorage.setItem(key, JSON.stringify(state)); }
  catch { message('Não foi possível salvar neste navegador. Baixe uma cópia de trabalho.'); }
}
function id() { return globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2); }
function button(text, style, action) {
  const node = el('button', text, 'action ' + style);
  node.type = 'button'; node.addEventListener('click', action); return node;
}
function download(name, value, type) {
  const url = URL.createObjectURL(new Blob([value], { type }));
  const link = el('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function renderResources() {
  const list = $('#resource-list'); list.replaceChildren();
  const query = $('#resource-search').value.toLocaleLowerCase('pt-BR');
  for (const resource of state.resources.filter(r => [r.name, r.area, r.category, r.group].join(' ').toLocaleLowerCase('pt-BR').includes(query))) {
    const row = el('div', undefined, 'admin-row');
    const info = el('div'); info.append(el('strong', resource.name), el('small', [resource.area, resource.category, resource.group].filter(Boolean).join(' · ')));
    const remove = button('Excluir', 'danger', () => {
      if (!confirm('Excluir o recurso "' + resource.name + '" do catálogo local?')) return;
      state.resources = state.resources.filter(r => r.id !== resource.id);
      state.deleted.push(resource.id); save(); renderResources(); message('Recurso excluído do catálogo local.');
    });
    row.append(info, remove); list.append(row);
  }
  if (!list.children.length) list.append(el('p', 'Nenhum recurso encontrado.'));
}
function renderRequests() {
  const list = $('#request-list'); list.replaceChildren();
  $('#pending-count').textContent = '(' + state.requests.filter(r => r.status === 'Pendente').length + ')';
  if (!state.requests.length) list.append(el('p', 'Nenhuma solicitação importada.'));
  for (const request of [...state.requests].reverse()) {
    const row = el('div', undefined, 'admin-row');
    const info = el('div');
    info.append(el('strong', request.resourceName + ' · ' + request.status));
    info.append(el('small', request.requester + ' · ' + request.team + ' · ' + request.email));
    info.append(el('small', 'Quantidade ' + request.quantity + ' · ' + request.purpose));
    if (request.start) info.append(el('small', request.start.replace('T', ' ') + ' até ' + request.end.replace('T', ' ')));
    const actions = el('div', undefined, 'actions');
    if (request.status === 'Pendente') {
      for (const [label, status, style] of [['Aceitar', 'Aprovada', ''], ['Recusar', 'Recusada', 'danger']]) {
        actions.append(button(label, style, () => {
          request.status = status; request.reviewedAt = new Date().toISOString();
          save(); renderRequests(); message('Solicitação ' + status.toLowerCase() + '.');
        }));
      }
    }
    row.append(info, actions); list.append(row);
  }
}
function showTab(tab) {
  for (const name of ['resources', 'requests', 'files']) $('#' + name + '-panel').hidden = name !== tab;
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
}
document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
$('#resource-form').addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(event.target);
  const resource = { id: id(), area: data.get('area'), category: data.get('category').trim(), group: data.get('group').trim(), name: data.get('name').trim() };
  if (!resource.name || !resource.category || !areas.includes(resource.area)) return;
  if (state.resources.some(r => r.area === resource.area && r.category.toLowerCase() === resource.category.toLowerCase() && r.name.toLowerCase() === resource.name.toLowerCase())) {
    message('Este recurso já existe nesta categoria.'); return;
  }
  state.resources.push(resource); save(); event.target.reset(); $('#resource-search').value = ''; renderResources(); message('Recurso cadastrado.');
});
$('#resource-search').addEventListener('input', renderResources);
function validRequest(r) {
  return r && ['id', 'resourceId', 'resourceName', 'area', 'requester', 'team', 'email', 'purpose', 'createdAt'].every(k => typeof r[k] === 'string' && r[k].length <= 500) &&
    r.id.length > 0 && areas.includes(r.area) && Number.isInteger(r.quantity) && r.quantity > 0 && r.quantity <= 9999 &&
    (!r.start || typeof r.start === 'string' && r.start.length <= 30) && (!r.end || typeof r.end === 'string' && r.end.length <= 30) &&
    !Number.isNaN(Date.parse(r.createdAt));
}
$('#request-file').addEventListener('change', async event => {
  try {
    const file = event.target.files[0]; if (!file) return;
    const data = JSON.parse(await file.text());
    if (data.format !== 'robocep-requests-v1' || !Array.isArray(data.requests) || !data.requests.every(validRequest)) throw new Error();
    let count = 0;
    for (const r of data.requests) {
      if (state.requests.some(existing => existing.id === r.id)) continue;
      state.requests.push({ ...r, status: 'Pendente', reviewedAt: null, start: r.start || '', end: r.end || '' }); count++;
    }
    save(); renderRequests(); message(count + ' solicitação(ões) importada(s).');
  } catch { message('Não foi possível importar. Selecione um arquivo de solicitações ROBOCEP válido.'); }
  finally { event.target.value = ''; }
});
$('#export-catalog').addEventListener('click', () => download('catalog.js', 'const CATALOG = ' + JSON.stringify(state.resources, null, 2) + ';\n', 'text/javascript;charset=utf-8'));
$('#export-sql').addEventListener('click', () => download('robocep-dados.sql', RobocepData.dataSQL(state), 'application/sql;charset=utf-8'));
$('#export-backup').addEventListener('click', () => download('robocep-gestao.json', JSON.stringify({ format: 'robocep-management-v1', ...state }, null, 2), 'application/json'));
$('#backup-file').addEventListener('change', async event => {
  try {
    const file = event.target.files[0]; if (!file) return;
    const data = JSON.parse(await file.text());
    const validResource = r => r && ['id', 'area', 'category', 'name'].every(k => typeof r[k] === 'string' && r[k].length <= 150) && areas.includes(r.area) && (!r.group || typeof r.group === 'string');
    if (data.format !== 'robocep-management-v1' || !Array.isArray(data.resources) || !data.resources.every(validResource) ||
      !Array.isArray(data.requests) || !data.requests.every(r => validRequest(r) && ['Pendente', 'Aprovada', 'Recusada'].includes(r.status)) ||
      !Array.isArray(data.deleted) || !data.deleted.every(id => typeof id === 'string')) throw new Error();
    if (!confirm('Substituir os dados locais pela cópia selecionada?')) return;
    state = { resources: data.resources, requests: data.requests, deleted: data.deleted }; save(); renderResources(); renderRequests(); message('Cópia restaurada.');
  } catch { message('Não foi possível restaurar esta cópia.'); }
  finally { event.target.value = ''; }
});
renderResources(); renderRequests();
