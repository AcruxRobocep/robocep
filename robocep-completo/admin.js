(() => {
  const $ = selector => document.querySelector(selector);
  const { request, normalize, formatDateTime } = window.Robocep;
  const make = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  };

  const state = {
    areas: [],
    categories: [],
    resources: [],
    requests: [],
    users: [],
  };
  let me = null;
  let activeTab = 'requests';
  let requestFilter = 'Todas';
  let editingId = null;
  let pollTimer = null;
  let polling = false;
  let toastTimer = null;

  function showToast(message, duration = 4200) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), duration);
  }

  function notice(message, tone = 'ok') {
    const element = $('#message');
    element.textContent = message;
    element.dataset.tone = tone;
  }

  function setError(element, message) {
    element.textContent = message || '';
    element.hidden = !message;
  }

  function button(text, style, handler) {
    const node = make('button', text, ('action ' + (style || '')).trim());
    node.type = 'button';
    node.addEventListener('click', handler);
    return node;
  }

  function statusClass(status) {
    return 'status-' + normalize(status).replace(/\s+/g, '-');
  }

  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  }

  function handleAccessError(error) {
    if (!error) return false;
    if (error.status === 401) {
      stopPolling();
      window.location.assign('index.html?login=1');
      return true;
    }
    if (error.status === 403) {
      stopPolling();
      $('#admin-content').hidden = true;
      $('#forbidden').hidden = false;
      return true;
    }
    return false;
  }

  function fillAreaSelects() {
    for (const selector of ['#resource-area', '#category-area']) {
      const select = $(selector);
      const previous = select.value;
      select.replaceChildren();
      for (const areaName of state.areas) {
        const option = make('option', areaName);
        option.value = areaName;
        select.append(option);
      }
      if (state.areas.includes(previous)) select.value = previous;
      else if (state.areas.length) select.value = state.areas[0];
    }
    renderResourceCategoryOptions();
  }

  function renderResourceCategoryOptions(preferredId) {
    const categorySelect = $('#resource-category');
    const current = preferredId !== undefined ? preferredId : categorySelect.value;
    const resourceArea = $('#resource-area').value;
    const categories = state.categories.filter(category => category.area === resourceArea);
    categorySelect.replaceChildren();
    if (!categories.length) {
      const option = make('option', 'Crie uma categoria nesta área primeiro');
      option.value = '';
      categorySelect.append(option);
      categorySelect.disabled = true;
      return;
    }
    categorySelect.disabled = false;
    for (const category of categories) {
      const option = make('option', category.name);
      option.value = category.id;
      categorySelect.append(option);
    }
    if (categories.some(category => category.id === current)) categorySelect.value = current;
    else categorySelect.value = categories[0].id;
  }

  function renderStats() {
    const pending = state.requests.filter(item => item.status === 'Pendente').length;
    $('#stat-pending').textContent = String(pending);
    $('#stat-requests').textContent = String(state.requests.length);
    $('#stat-resources').textContent = String(state.resources.length);
    $('#stat-users').textContent = String(state.users.length);
    $('#pending-count').textContent = pending ? '(' + pending + ')' : '';
  }

  function renderRequests() {
    const list = $('#request-list');
    list.replaceChildren();
    const visible = state.requests.filter(item => requestFilter === 'Todas' || item.status === requestFilter);
    if (!visible.length) {
      list.append(make('p', state.requests.length ? 'Nenhum pedido com este status.' : 'Nenhum pedido recebido ainda.', 'empty-state'));
      return;
    }
    for (const item of visible) {
      const row = make('article', undefined, 'admin-row request-card');
      const info = make('div', undefined, 'admin-row-info');
      const title = make('div', undefined, 'row-title');
      title.append(make('strong', item.resourceName), make('span', item.status, 'status ' + statusClass(item.status)));
      info.append(title);
      info.append(make('small', item.requester + (item.team ? ' · ' + item.team : '') + ' · ' + item.email));
      info.append(make('small', 'Quantidade ' + item.quantity + ' · ' + item.area + (item.category ? ' / ' + item.category : '')));
      info.append(make('p', item.purpose, 'request-purpose'));
      if (item.start) info.append(make('small', 'Período: ' + formatDateTime(item.start) + ' até ' + formatDateTime(item.end)));
      info.append(make(
        'small',
        'Recebido em ' + formatDateTime(item.createdAt) + (item.reviewedAt ? ' · Analisado em ' + formatDateTime(item.reviewedAt) : ''),
        'request-date'
      ));
      row.append(info);
      if (item.status === 'Pendente') {
        const actions = make('div', undefined, 'actions');
        actions.append(
          button('Aceitar', '', () => reviewRequest(item, 'Aprovada')),
          button('Recusar', 'danger', () => reviewRequest(item, 'Recusada'))
        );
        row.append(actions);
      }
      list.append(row);
    }
  }

  async function reviewRequest(item, status) {
    const actionText = status === 'Aprovada' ? 'aprovar' : 'recusar';
    if (!window.confirm('Deseja ' + actionText + ' o pedido de "' + item.requester + '"?')) return;
    try {
      const result = await request('/api/requests/' + encodeURIComponent(item.id), {
        method: 'PATCH',
        body: { status },
      });
      const index = state.requests.findIndex(entry => entry.id === item.id);
      if (index !== -1) state.requests[index] = result.request;
      renderRequests();
      renderStats();
      notice('Pedido ' + (status === 'Aprovada' ? 'aprovado' : 'recusado') + '.');
    } catch (error) {
      if (handleAccessError(error)) return;
      notice(error.message, 'error');
    }
  }

  function renderResources() {
    const list = $('#resource-list');
    list.replaceChildren();
    const query = normalize($('#resource-search').value.trim());
    const visible = state.resources.filter(resource => {
      const fields = (resource.customFields || []).flatMap(field => [field.label, field.value]);
      return normalize([
        resource.name, resource.area, resource.category, resource.group, ...fields,
      ].join(' ')).includes(query);
    });
    if (!visible.length) {
      list.append(make('p', state.resources.length ? 'Nenhum item encontrado para esta busca.' : 'Nenhum item cadastrado.', 'empty-state'));
      return;
    }
    for (const resource of visible) {
      const row = make('article', undefined, 'admin-row');
      const info = make('div', undefined, 'admin-row-info');
      const title = make('div', undefined, 'row-title');
      title.append(make('strong', resource.name), make('span', resource.area, 'tag'));
      info.append(title);
      info.append(make('small', resource.category + (resource.group ? ' · ' + resource.group : '')));
      if (resource.customFields && resource.customFields.length) {
        info.append(make(
          'small',
          resource.customFields.length + (resource.customFields.length === 1 ? ' campo personalizado' : ' campos personalizados') + ': ' +
            resource.customFields.map(field => field.label).join(', '),
          'custom-fields-summary'
        ));
      }
      const actions = make('div', undefined, 'actions');
      actions.append(
        button('Editar', 'secondary', () => startEdit(resource)),
        button('Excluir', 'danger', () => deleteResource(resource))
      );
      row.append(info, actions);
      list.append(row);
    }
  }

  function updateCustomFieldsEmpty() {
    $('#custom-fields-empty').hidden = Boolean($('#custom-fields').children.length);
  }

  function addCustomFieldRow(field = {}) {
    const row = make('div', undefined, 'custom-field-row');
    const labelInput = make('input');
    labelInput.type = 'text';
    labelInput.maxLength = 100;
    labelInput.placeholder = 'Título do campo';
    labelInput.value = field.label || '';
    labelInput.dataset.role = 'label';
    labelInput.setAttribute('aria-label', 'Título do campo personalizado');
    const valueInput = make('input');
    valueInput.type = 'text';
    valueInput.maxLength = 2000;
    valueInput.placeholder = 'Conteúdo (opcional)';
    valueInput.value = field.value || '';
    valueInput.dataset.role = 'value';
    valueInput.setAttribute('aria-label', 'Conteúdo do campo personalizado');
    const remove = button('Remover', 'danger small', () => {
      row.remove();
      updateCustomFieldsEmpty();
    });
    remove.setAttribute('aria-label', 'Remover campo personalizado');
    row.append(labelInput, valueInput, remove);
    $('#custom-fields').append(row);
    return labelInput;
  }

  function setCustomFields(fields) {
    const container = $('#custom-fields');
    container.replaceChildren();
    for (const field of fields || []) addCustomFieldRow(field);
    updateCustomFieldsEmpty();
  }

  function collectCustomFields() {
    const fields = [];
    const seen = new Set();
    for (const row of $('#custom-fields').children) {
      const label = row.querySelector('[data-role="label"]').value.trim();
      const value = row.querySelector('[data-role="value"]').value.trim();
      if (!label && !value) continue;
      if (!label) throw new Error('Todo campo personalizado precisa de um título.');
      const key = normalize(label);
      if (seen.has(key)) throw new Error('Não repita o título "' + label + '" nos campos personalizados.');
      seen.add(key);
      fields.push({ label, value });
    }
    return fields;
  }

  function resetResourceForm(options = {}) {
    const form = $('#resource-form');
    const previousArea = options.area !== undefined ? options.area : $('#resource-area').value;
    const previousCategory = options.categoryId !== undefined ? options.categoryId : $('#resource-category').value;
    form.reset();
    editingId = null;
    $('#resource-form-title').textContent = 'Novo cadastro';
    $('#save-resource').textContent = 'Cadastrar item';
    $('#cancel-edit').hidden = true;
    setCustomFields([]);
    setError($('#resource-error'), '');
    if (state.areas.includes(previousArea)) $('#resource-area').value = previousArea;
    renderResourceCategoryOptions(previousCategory);
  }

  function startEdit(resource) {
    editingId = resource.id;
    $('#resource-form-title').textContent = 'Editar item';
    $('#save-resource').textContent = 'Salvar alterações';
    $('#cancel-edit').hidden = false;
    const form = $('#resource-form');
    $('#resource-area').value = state.areas.includes(resource.area) ? resource.area : state.areas[0] || '';
    renderResourceCategoryOptions(resource.categoryId);
    form.elements.namedItem('group').value = resource.group || '';
    form.elements.namedItem('name').value = resource.name;
    setCustomFields(resource.customFields || []);
    setError($('#resource-error'), '');
    $('#resource-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
    form.elements.namedItem('name').focus({ preventScroll: true });
  }

  async function submitResource(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const errorElement = $('#resource-error');
    setError(errorElement, '');
    const name = form.elements.namedItem('name').value.trim();
    const resourceArea = form.elements.namedItem('area').value;
    const categoryId = form.elements.namedItem('categoryId').value;
    const group = form.elements.namedItem('group').value.trim();
    if (!name) {
      setError(errorElement, 'Informe o nome do item.');
      form.elements.namedItem('name').focus();
      return;
    }
    if (!resourceArea || !categoryId) {
      setError(errorElement, 'Selecione uma área e uma categoria. Se não houver categoria, crie uma na aba Categorias.');
      return;
    }
    let customFields;
    try {
      customFields = collectCustomFields();
    } catch (error) {
      setError(errorElement, error.message);
      return;
    }
    const submit = $('#save-resource');
    submit.disabled = true;
    submit.textContent = 'Salvando…';
    try {
      const wasEditing = Boolean(editingId);
      if (wasEditing) {
        await request('/api/admin/resources/' + encodeURIComponent(editingId), {
          method: 'PUT',
          body: { name, area: resourceArea, categoryId, group, customFields },
        });
      } else {
        await request('/api/admin/resources', {
          method: 'POST',
          body: { name, area: resourceArea, categoryId, group, customFields },
        });
      }
      notice(wasEditing ? 'Item atualizado.' : 'Item cadastrado.');
      $('#resource-search').value = '';
      resetResourceForm({ area: resourceArea, categoryId });
      try {
        await refreshCatalog();
      } catch (refreshError) {
        if (!handleAccessError(refreshError)) {
          notice('O item foi salvo, mas a lista não pôde ser atualizada: ' + refreshError.message, 'error');
        }
      }
    } catch (error) {
      if (handleAccessError(error)) return;
      setError(errorElement, error.message);
    } finally {
      submit.disabled = false;
      submit.textContent = editingId ? 'Salvar alterações' : 'Cadastrar item';
    }
  }

  async function deleteResource(resource) {
    if (!window.confirm('Excluir o item "' + resource.name + '" do catálogo? Os pedidos antigos continuarão registrados.')) return;
    try {
      await request('/api/admin/resources/' + encodeURIComponent(resource.id), { method: 'DELETE' });
      notice('Item excluído.');
      if (editingId === resource.id) resetResourceForm();
      try {
        await refreshCatalog();
      } catch (refreshError) {
        if (!handleAccessError(refreshError)) {
          notice('O item foi excluído, mas a lista não pôde ser atualizada: ' + refreshError.message, 'error');
        }
      }
    } catch (error) {
      if (handleAccessError(error)) return;
      notice(error.message, 'error');
    }
  }

  function renderCategories() {
    const list = $('#category-list');
    list.replaceChildren();
    if (!state.categories.length) {
      list.append(make('p', 'Nenhuma categoria cadastrada.', 'empty-state'));
      return;
    }
    for (const category of state.categories) {
      const row = make('article', undefined, 'admin-row');
      const info = make('div', undefined, 'admin-row-info');
      const title = make('div', undefined, 'row-title');
      title.append(make('strong', category.name), make('span', category.area, 'tag'));
      info.append(title);
      const count = Number(category.resourceCount) || 0;
      info.append(make('small', count + (count === 1 ? ' item cadastrado' : ' itens cadastrados')));
      const actions = make('div', undefined, 'actions');
      const isFallbackInUse = normalize(category.name) === 'sem categoria' && count > 0;
      const remove = button('Excluir', 'danger', () => deleteCategory(category));
      if (isFallbackInUse) {
        remove.disabled = true;
        remove.title = 'Mova os itens para outra categoria antes de excluir esta categoria.';
      }
      actions.append(remove);
      row.append(info, actions);
      list.append(row);
    }
  }

  async function submitCategory(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const errorElement = $('#category-error');
    setError(errorElement, '');
    const name = form.elements.namedItem('name').value.trim();
    const categoryArea = form.elements.namedItem('area').value;
    if (!name) {
      setError(errorElement, 'Informe o nome da categoria.');
      form.elements.namedItem('name').focus();
      return;
    }
    if (!categoryArea) {
      setError(errorElement, 'Selecione uma área.');
      return;
    }
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'Criando…';
    try {
      await request('/api/admin/categories', {
        method: 'POST',
        body: { name, area: categoryArea },
      });
      form.elements.namedItem('name').value = '';
      notice('Categoria criada.');
      try {
        await refreshCatalog();
      } catch (refreshError) {
        if (!handleAccessError(refreshError)) {
          notice('A categoria foi criada, mas a lista não pôde ser atualizada: ' + refreshError.message, 'error');
        }
      }
    } catch (error) {
      if (handleAccessError(error)) return;
      setError(errorElement, error.message);
    } finally {
      submit.disabled = false;
      submit.textContent = 'Criar categoria';
    }
  }

  async function deleteCategory(category) {
    const count = Number(category.resourceCount) || 0;
    if (normalize(category.name) === 'sem categoria' && count > 0) {
      notice('A categoria "Sem categoria" está em uso. Mova os itens para outra categoria antes de excluí-la.', 'error');
      return;
    }
    const question = count > 0
      ? 'Excluir a categoria "' + category.name + '"? Os ' + count + (count === 1 ? ' item cadastrado será movido' : ' itens cadastrados serão movidos') + ' para "Sem categoria".'
      : 'Excluir a categoria "' + category.name + '"?';
    if (!window.confirm(question)) return;
    try {
      const result = await request('/api/admin/categories/' + encodeURIComponent(category.id), { method: 'DELETE' });
      notice(result.moved
        ? 'Categoria excluída. ' + result.moved + (result.moved === 1 ? ' item foi movido' : ' itens foram movidos') + ' para "Sem categoria".'
        : 'Categoria excluída.');
      try {
        await refreshCatalog();
      } catch (refreshError) {
        if (!handleAccessError(refreshError)) {
          notice('A categoria foi excluída, mas a lista não pôde ser atualizada: ' + refreshError.message, 'error');
        }
      }
    } catch (error) {
      if (handleAccessError(error)) return;
      notice(error.message, 'error');
    }
  }

  function renderUsers() {
    const list = $('#user-list');
    list.replaceChildren();
    if (!state.users.length) {
      list.append(make('p', 'Nenhum usuário cadastrado.', 'empty-state'));
      return;
    }
    for (const user of state.users) {
      const row = make('article', undefined, 'admin-row');
      const info = make('div', undefined, 'admin-row-info');
      const title = make('div', undefined, 'row-title');
      title.append(make('strong', user.name));
      title.append(make('span', user.role === 'admin' ? 'Administrador' : 'Usuário', 'role-badge ' + (user.role === 'admin' ? 'role-admin' : 'role-user')));
      if (me && user.id === me.id) title.append(make('span', 'Você', 'self-note'));
      info.append(title);
      info.append(make('small', user.email));
      info.append(make('small', (user.team || 'Equipe não informada') + ' · Cadastro em ' + formatDateTime(user.createdAt)));
      row.append(info);
      if (!me || user.id !== me.id) {
        const actions = make('div', undefined, 'actions');
        const promote = user.role === 'admin';
        actions.append(button(
          promote ? 'Remover administrador' : 'Tornar administrador',
          promote ? 'danger' : 'secondary',
          () => toggleAdmin(user)
        ));
        row.append(actions);
      }
      list.append(row);
    }
  }

  async function toggleAdmin(user) {
    const newRole = user.role === 'admin' ? 'user' : 'admin';
    const message = newRole === 'admin'
      ? 'Dar a função de administrador para ' + user.name + '? Essa pessoa poderá ver todos os pedidos e gerenciar o site.'
      : 'Remover a função de administrador de ' + user.name + '?';
    if (!window.confirm(message)) return;
    try {
      const result = await request('/api/admin/users/' + encodeURIComponent(user.id), {
        method: 'PATCH',
        body: { role: newRole },
      });
      const index = state.users.findIndex(entry => entry.id === user.id);
      if (index !== -1) state.users[index] = result.user;
      renderUsers();
      renderStats();
      notice(newRole === 'admin' ? 'Função de administrador concedida.' : 'Função de administrador removida.');
    } catch (error) {
      if (handleAccessError(error)) return;
      notice(error.message, 'error');
    }
  }

  async function refreshRequests(notifyNew = false) {
    const data = await request('/api/requests');
    const incoming = data.requests || [];
    if (notifyNew) {
      const known = new Set(state.requests.map(item => item.id));
      const newPending = incoming.filter(item => item.status === 'Pendente' && !known.has(item.id));
      if (newPending.length) {
        showToast(newPending.length === 1 ? 'Novo pedido recebido.' : newPending.length + ' novos pedidos recebidos.');
      }
    }
    state.requests = incoming;
    renderRequests();
    renderStats();
  }

  async function refreshCatalog() {
    const data = await request('/api/catalog');
    state.areas = data.areas;
    state.categories = data.categories;
    state.resources = data.resources;
    fillAreaSelects();
    renderResources();
    renderCategories();
    renderStats();
  }

  async function refreshUsers() {
    const data = await request('/api/admin/users');
    state.users = data.users;
    renderUsers();
    renderStats();
  }

  function showTab(tab) {
    activeTab = tab;
    for (const name of ['requests', 'resources', 'categories', 'users']) {
      $('#' + name + '-panel').hidden = name !== tab;
    }
    document.querySelectorAll('[data-tab]').forEach(tabButton => {
      tabButton.setAttribute('aria-selected', String(tabButton.dataset.tab === tab));
      tabButton.tabIndex = tabButton.dataset.tab === tab ? 0 : -1;
    });
    if (tab === 'requests') {
      refreshRequests(true).catch(error => { if (!handleAccessError(error)) {} });
    }
    if (tab === 'resources' || tab === 'categories') {
      renderResourceCategoryOptions();
    }
  }

  function bindAdminEvents() {
    document.querySelectorAll('[data-tab]').forEach(tabButton => {
      tabButton.addEventListener('click', () => showTab(tabButton.dataset.tab));
    });
    const tabs = Array.from(document.querySelectorAll('[data-tab]'));
    $('.admin-tabs').addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const currentIndex = tabs.findIndex(tabButton => tabButton.dataset.tab === activeTab);
      const nextIndex = (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      const next = tabs[nextIndex];
      event.preventDefault();
      showTab(next.dataset.tab);
      next.focus();
    });

    $('#request-filter').addEventListener('change', event => {
      requestFilter = event.target.value;
      renderRequests();
    });
    $('#refresh-requests').addEventListener('click', async () => {
      try {
        await refreshRequests(true);
        notice('Pedidos atualizados.');
      } catch (error) {
        if (!handleAccessError(error)) notice(error.message, 'error');
      }
    });

    $('#resource-area').addEventListener('change', () => renderResourceCategoryOptions());
    $('#add-field').addEventListener('click', () => {
      const input = addCustomFieldRow();
      updateCustomFieldsEmpty();
      input.focus();
    });
    $('#cancel-edit').addEventListener('click', () => resetResourceForm());
    $('#resource-form').addEventListener('submit', submitResource);
    $('#resource-search').addEventListener('input', renderResources);

    $('#category-form').addEventListener('submit', submitCategory);
  }

  function startPolling() {
    stopPolling();
    pollTimer = window.setInterval(async () => {
      if (polling || document.hidden || !me || me.role !== 'admin') return;
      polling = true;
      try {
        await refreshRequests(true);
      } catch (error) {
        handleAccessError(error);
      } finally {
        polling = false;
      }
    }, 10000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && me && me.role === 'admin') {
        refreshRequests(true).catch(error => { handleAccessError(error); });
      }
    });
  }

  async function logout() {
    try {
      await request('/api/logout', { method: 'POST' });
    } catch (error) {
      if (error.status !== 401) {
        showToast(error.message);
        return;
      }
    }
    window.location.assign('index.html?login=1');
  }

  async function boot() {
    let user;
    try {
      const result = await request('/api/me');
      user = result.user;
    } catch (error) {
      if (error.status === 401) {
        window.location.assign('index.html?login=1');
        return;
      }
      $('#admin-loading').hidden = true;
      $('#forbidden').hidden = false;
      $('#forbidden-title').textContent = 'Não foi possível carregar o painel';
      $('#forbidden').querySelector('p').textContent = error.message;
      return;
    }

    if (!user) {
      window.location.assign('index.html?login=1');
      return;
    }

    me = user;
    $('#admin-loading').hidden = true;
    $('#logout').hidden = false;
    $('#admin-user').hidden = false;
    $('#admin-user').textContent = 'Olá, ' + (String(me.name).trim().split(/\s+/)[0] || '') ;
    $('#admin-user').title = me.email;
    $('#logout').addEventListener('click', logout);

    if (me.role !== 'admin') {
      $('#forbidden').hidden = false;
      return;
    }

    $('#admin-content').hidden = false;
    bindAdminEvents();
    try {
      await Promise.all([refreshRequests(false), refreshCatalog(), refreshUsers()]);
    } catch (error) {
      if (handleAccessError(error)) return;
      $('#admin-content').hidden = true;
      $('#forbidden').hidden = false;
      $('#forbidden-title').textContent = 'Não foi possível carregar o painel';
      $('#forbidden').querySelector('p').textContent = error.message;
      return;
    }
    startPolling();
  }

  boot();
})();
