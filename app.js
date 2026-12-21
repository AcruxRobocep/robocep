const $ = selector => document.querySelector(selector);
const areas = ['Todas', ...new Set(CATALOG.map(item => item.area))];
const make = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
};
const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const resourceId = (item, index) => item.id || 'resource-' + String(index + 1).padStart(3, '0');
const findResource = entry => entry.id ? CATALOG.find((item, index) => resourceId(item, index) === entry.id) : CATALOG[entry.index];
let activeArea = 'Todas';
let draftItems = [];
try {
  const saved = JSON.parse(localStorage.getItem('robocep-draft') || '[]');
  if (Array.isArray(saved)) draftItems = saved.filter(entry => findResource(entry) && Number.isInteger(entry.quantity) && entry.quantity > 0);
} catch {}
function saveDraft() {
  try { localStorage.setItem('robocep-draft', JSON.stringify(draftItems)); } catch {}
  $('#count').textContent = draftItems.length;
}
function renderTabs() {
  const tabs = $('#tabs');
  tabs.replaceChildren();
  for (const area of areas) {
    const button = make('button', area, 'tab');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(area === activeArea));
    button.addEventListener('click', () => {
      activeArea = area;
      renderTabs();
      renderCatalog();
    });
    tabs.append(button);
  }
}
function renderCatalog() {
  const query = normalize($('#search').value.trim());
  const results = $('#results');
  results.replaceChildren();
  const matches = CATALOG.map((item, index) => ({ item, index })).filter(({ item }) =>
    (activeArea === 'Todas' || item.area === activeArea) &&
    normalize([item.name, item.area, item.category, item.group].join(' ')).includes(query)
  );
  for (const { item, index } of matches) {
    const card = make('button', undefined, 'card');
    card.type = 'button';
    card.append(make('span', item.category, 'tag'), make('h3', item.name));
    card.append(make('p', item.group || item.area));
    card.append(make('span', 'Ver recurso →', 'more'));
    card.addEventListener('click', () => showDetail(index));
    results.append(card);
  }
  $('#total').textContent = matches.length + (matches.length === 1 ? ' recurso' : ' recursos');
  $('#empty').hidden = matches.length > 0;
}
function showDetail(index) {
  const item = CATALOG[index];
  const content = $('#detail-content');
  content.replaceChildren(make('div', item.area + ' / ' + item.category, 'eyebrow dark'), make('h2', item.name));
  content.append(make('p', item.group || 'Recurso da central ROBOCEP.'));
  content.append(make('p', 'A disponibilidade deve ser confirmada com a coordenação.'));
  const form = make('form');
  const label = make('label', 'Quantidade');
  const quantity = make('input');
  quantity.type = 'number'; quantity.min = '1'; quantity.max = '9999'; quantity.step = '1'; quantity.value = '1'; quantity.required = true;
  label.append(quantity);
  form.append(label);
  const scheduled = ['Espaço', 'Equipamento'].includes(item.area);
  let start, end;
  if (scheduled) {
    const startLabel = make('label', 'Início');
    start = make('input'); start.type = 'datetime-local'; start.required = true; startLabel.append(start);
    const endLabel = make('label', 'Término');
    end = make('input'); end.type = 'datetime-local'; end.required = true; endLabel.append(end);
    const update = () => { end.min = start.value; end.setCustomValidity(end.value && end.value <= start.value ? 'Informe um término posterior ao início.' : ''); };
    start.addEventListener('input', update); end.addEventListener('input', update);
    form.append(startLabel, endLabel);
  }
  const purposeLabel = make('label', 'Finalidade');
  const purpose = make('textarea'); purpose.required = true; purpose.maxLength = 300; purpose.rows = 3;
  purposeLabel.append(purpose); form.append(purposeLabel);
  const submit = make('button', 'Adicionar ao rascunho', 'action'); submit.type = 'submit'; form.append(submit);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!purpose.value.trim()) { purpose.focus(); return; }
    if (scheduled && end.value <= start.value) return;
    draftItems.push({ id: resourceId(item, index), index, quantity: Number(quantity.value), purpose: purpose.value.trim(), start: start?.value || '', end: end?.value || '' });
    saveDraft();
    $('#detail').close();
    showDraft();
  });
  content.append(form);
  $('#detail').showModal();
}
function showDraft() {
  renderDraft();
  $('#draft').showModal();
}
function renderDraft() {
  const content = $('#draft-content');
  content.replaceChildren();
  if (!draftItems.length) {
    content.append(make('p', 'Seu rascunho está vazio. Escolha um recurso no catálogo.'));
    return;
  }
  draftItems.forEach((entry, position) => {
    const row = make('div', undefined, 'draft-row');
    const info = make('div');
    const resource = findResource(entry);
    info.append(make('strong', resource.name), make('small', 'Quantidade ' + entry.quantity + ' · ' + resource.area));
    if (entry.start) info.append(make('small', entry.start.replace('T', ' ') + ' até ' + entry.end.replace('T', ' ')));
    info.append(make('small', entry.purpose || ''));
    const remove = make('button', 'Remover', 'action secondary');
    remove.addEventListener('click', () => { draftItems.splice(position, 1); saveDraft(); renderDraft(); });
    row.append(info, remove); content.append(row);
  });
  const actions = make('div', undefined, 'actions');
  const exportButton = make('button', 'Baixar solicitação', 'action');
  exportButton.addEventListener('click', () => {
    const lines = ['ROBOCEP — Rascunho de solicitação', ''];
    draftItems.forEach((entry, i) => {
      const item = findResource(entry);
      lines.push((i + 1) + '. ' + item.name, 'Área: ' + item.area + ' / ' + item.category, 'Quantidade: ' + entry.quantity, 'Finalidade: ' + (entry.purpose || ''));
      if (entry.start) lines.push('Período: ' + entry.start.replace('T', ' ') + ' até ' + entry.end.replace('T', ' '));
      lines.push('');
    });
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
    const link = make('a'); link.href = url; link.download = 'solicitacao-robocep.txt'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  const form = make('form');
  const fields = {};
  for (const [key, label, type] of [['name', 'Nome do solicitante', 'text'], ['team', 'Equipe', 'text'], ['email', 'E-mail', 'email']]) {
    const wrapper = make('label', label);
    const input = make('input'); input.type = type; input.required = true; input.maxLength = 150;
    wrapper.append(input); form.append(wrapper); fields[key] = input;
  }
  const send = make('button', 'Baixar para enviar à gestão', 'action'); send.type = 'submit'; form.append(send);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (Object.values(fields).some(input => !input.value.trim())) return;
    const created = new Date().toISOString();
    const batch = draftItems.map((entry, index) => {
      const item = findResource(entry);
      return { id: newLocalId() + '-' + index, resourceId: resourceId(item, CATALOG.indexOf(item)), resourceName: item.name,
        area: item.area, requester: fields.name.value.trim(), team: fields.team.value.trim(), email: fields.email.value.trim(),
        quantity: entry.quantity, purpose: entry.purpose, start: entry.start, end: entry.end, status: 'Pendente', createdAt: created };
    });
    downloadFile('solicitacoes-robocep.json', JSON.stringify({ format: 'robocep-requests-v1', requests: batch }, null, 2), 'application/json');
  });
  content.append(form, make('p', 'Envie o arquivo baixado à gestão para análise. O catálogo funciona localmente.'));
  actions.append(exportButton); content.append(actions);
}
function newLocalId() {
  return globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}
function downloadFile(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = make('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('#search').addEventListener('input', renderCatalog);
$('#open-draft').addEventListener('click', showDraft);
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
saveDraft();
renderTabs();
renderCatalog();
