(() => {
  const $ = selector => document.querySelector(selector);
  const { request, normalize, formatDateTime } = window.Robocep;
  const make = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  };

  let currentUser = null;
  let catalog = { areas: [], categories: [], resources: [] };
  let activeArea = 'Todas';
  let activeCategory = 'all';
  let myRequests = [];
  let toastTimer = null;

  function showToast(message, duration = 4200) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), duration);
  }

  function showFormError(element, message) {
    element.textContent = message || '';
    element.hidden = !message;
  }

  function firstName(name) {
    return String(name || '').trim().split(/\s+/)[0] || '';
  }

  function updateHeader() {
    const logged = Boolean(currentUser);
    $('#nav-home').hidden = !logged;
    $('#nav-catalog').hidden = !logged;
    $('#user-chip').hidden = !logged;
    $('#open-orders').hidden = !logged;
    $('#logout').hidden = !logged;
    $('#open-auth').hidden = logged;
    $('#admin-link').hidden = !logged || currentUser.role !== 'admin';
    if (logged) {
      $('#user-chip').textContent = 'Olá, ' + firstName(currentUser.name);
      $('#user-chip').title = currentUser.email;
    }
    $('#count').textContent = String(myRequests.length);
  }

  function closeDialogs() {
    document.querySelectorAll('dialog').forEach(dialog => {
      if (dialog.open) dialog.close();
    });
  }

  function setAuthTab(mode, options = {}) {
    const register = mode === 'register';
    document.querySelectorAll('.auth-tab').forEach(tab => {
      const selected = tab.dataset.authTab === mode;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    $('#login-panel').hidden = register;
    $('#register-panel').hidden = !register;
    showFormError($('#login-error'), '');
    showFormError($('#register-error'), '');
    if (options.focus) {
      const input = (register ? $('#register-form') : $('#login-form')).querySelector('input');
      if (input) input.focus();
    }
  }

  function showAuthView(mode = 'login', options = {}) {
    $('#loading').hidden = true;
    $('#site-view').hidden = true;
    $('#auth-view').hidden = false;
    updateHeader();
    setAuthTab(mode, options);
  }

  function handleAuthFailure(error) {
    if (!error || error.status !== 401) return false;
    currentUser = null;
    myRequests = [];
    closeDialogs();
    showAuthView('login');
    showFormError($('#login-error'), 'Sua sessão expirou. Entre novamente para continuar.');
    return true;
  }

  async function loadSite() {
    const [data, orders] = await Promise.all([
      request('/api/catalog'),
      request('/api/my-requests'),
    ]);
    catalog = data;
    myRequests = orders.requests || [];
    activeArea = 'Todas';
    activeCategory = 'all';
    $('#search').value = '';
    $('#loading').hidden = true;
    $('#auth-view').hidden = true;
    $('#site-view').hidden = false;
    updateHeader();
    renderTabs();
    renderCategoryFilter();
    renderCatalog();
    if (window.location.hash) {
      try {
        const target = document.querySelector(window.location.hash);
        if (target) target.scrollIntoView();
      } catch {}
    }
  }

  function renderTabs() {
    const tabs = $('#tabs');
    tabs.replaceChildren();
    for (const area of ['Todas', ...catalog.areas]) {
      const button = make('button', area, 'tab');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(area === activeArea));
      button.addEventListener('click', () => {
        activeArea = area;
        activeCategory = 'all';
        renderTabs();
        renderCategoryFilter();
        renderCatalog();
      });
      tabs.append(button);
    }
  }

  function renderCategoryFilter() {
    const select = $('#category-filter');
    select.replaceChildren();
    const all = make('option', 'Todas as categorias');
    all.value = 'all';
    select.append(all);
    const categories = catalog.categories.filter(category => activeArea === 'Todas' || category.area === activeArea);
    for (const category of categories) {
      const option = make('option', activeArea === 'Todas' ? category.name + ' · ' + category.area : category.name);
      option.value = category.id;
      select.append(option);
    }
    if (!categories.some(category => category.id === activeCategory)) activeCategory = 'all';
    select.value = activeCategory;
  }

  function resourceMatches(resource, query) {
    if (activeArea !== 'Todas' && resource.area !== activeArea) return false;
    if (activeCategory !== 'all' && resource.categoryId !== activeCategory) return false;
    if (!query) return true;
    const fields = (resource.customFields || []).flatMap(field => [field.label, field.value]);
    return normalize([
      resource.name, resource.area, resource.category, resource.group, ...fields,
    ].join(' ')).includes(query);
  }

  function renderCatalog() {
    const query = normalize($('#search').value.trim());
    const results = $('#results');
    results.replaceChildren();
    const matches = catalog.resources.filter(resource => resourceMatches(resource, query));
    for (const resource of matches) {
      const card = make('button', undefined, 'card');
      card.type = 'button';
      card.append(make('span', resource.category, 'tag'), make('h3', resource.name));
      card.append(make('p', resource.group || resource.area));
      if (resource.customFields && resource.customFields.length) {
        card.append(make('p', resource.customFields.length + (resource.customFields.length === 1 ? ' campo personalizado' : ' campos personalizados'), 'card-meta'));
      }
      card.append(make('span', 'Ver e pedir →', 'more'));
      card.addEventListener('click', () => showDetail(resource));
      results.append(card);
    }
    $('#total').textContent = matches.length + (matches.length === 1 ? ' recurso' : ' recursos');
    $('#empty').hidden = matches.length > 0;
  }

  function addCustomFields(content, customFields) {
    if (!customFields || !customFields.length) return;
    const list = make('dl', undefined, 'field-list');
    for (const field of customFields) {
      list.append(make('dt', field.label), make('dd', field.value || '—'));
    }
    content.append(list);
  }

  function showDetail(resource) {
    const content = $('#detail-content');
    content.replaceChildren();
    content.append(make('div', resource.area + ' / ' + resource.category, 'eyebrow dark'));
    const title = make('h2', resource.name);
    title.id = 'detail-title';
    content.append(title);
    content.append(make('p', resource.group || 'Recurso da central ROBOCEP.', 'detail-group'));
    addCustomFields(content, resource.customFields);

    const scheduled = ['Espaço', 'Equipamento'].includes(resource.area);
    const form = make('form', undefined, 'request-form');
    form.noValidate = true;

    const quantityLabel = make('label', 'Quantidade');
    const quantity = make('input');
    quantity.type = 'number';
    quantity.name = 'quantity';
    quantity.min = '1';
    quantity.max = '9999';
    quantity.step = '1';
    quantity.value = '1';
    quantity.required = true;
    quantityLabel.append(quantity);
    form.append(quantityLabel);

    let start;
    let end;
    if (scheduled) {
      const startLabel = make('label', 'Início');
      start = make('input');
      start.type = 'datetime-local';
      start.name = 'start';
      start.required = true;
      startLabel.append(start);
      const endLabel = make('label', 'Término');
      end = make('input');
      end.type = 'datetime-local';
      end.name = 'end';
      end.required = true;
      endLabel.append(end);
      form.append(startLabel, endLabel);
      const updateEnd = () => {
        end.min = start.value;
        end.setCustomValidity(end.value && end.value <= start.value ? 'Informe um término posterior ao início.' : '');
      };
      start.addEventListener('input', updateEnd);
      end.addEventListener('input', updateEnd);
    }

    const purposeLabel = make('label', 'Finalidade');
    const purpose = make('textarea');
    purpose.name = 'purpose';
    purpose.required = true;
    purpose.maxLength = 300;
    purpose.rows = 3;
    purpose.placeholder = 'Conte para que você vai usar este recurso.';
    purposeLabel.append(purpose);
    form.append(purposeLabel);

    const error = make('p', undefined, 'form-error');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    form.append(error);

    const submit = make('button', 'Enviar pedido', 'action');
    submit.type = 'submit';
    form.append(submit);
    form.append(make('p', 'O pedido será enviado à administração com o nome, o e-mail e a equipe da sua conta.', 'hint form-hint'));

    form.addEventListener('submit', async event => {
      event.preventDefault();
      showFormError(error, '');
      const quantityValue = Number(quantity.value);
      if (!Number.isInteger(quantityValue) || quantityValue < 1 || quantityValue > 9999) {
        showFormError(error, 'Informe uma quantidade inteira entre 1 e 9999.');
        quantity.focus();
        return;
      }
      if (!purpose.value.trim()) {
        showFormError(error, 'Informe a finalidade do pedido.');
        purpose.focus();
        return;
      }
      if (scheduled) {
        if (!start.value || !end.value) {
          showFormError(error, 'Informe o início e o término.');
          return;
        }
        if (end.value <= start.value) {
          showFormError(error, 'O término precisa ser posterior ao início.');
          end.focus();
          return;
        }
      }

      const label = submit.textContent;
      submit.disabled = true;
      submit.textContent = 'Enviando…';
      try {
        await request('/api/requests', {
          method: 'POST',
          body: {
            resourceId: resource.id,
            quantity: quantityValue,
            purpose: purpose.value.trim(),
            start: scheduled ? start.value : '',
            end: scheduled ? end.value : '',
          },
        });
        $('#detail').close();
        showToast('Pedido enviado ao administrador.');
        try {
          await refreshMyRequests();
          openOrdersDialog({ sent: true });
        } catch (refreshError) {
          if (!handleAuthFailure(refreshError)) showToast(refreshError.message);
        }
      } catch (requestError) {
        if (handleAuthFailure(requestError)) return;
        showFormError(error, requestError.message);
      } finally {
        submit.disabled = false;
        submit.textContent = label;
      }
    });

    content.append(form);
    if (!$('#detail').open) $('#detail').showModal();
  }

  async function refreshMyRequests() {
    const data = await request('/api/my-requests');
    myRequests = data.requests || [];
    updateHeader();
    return myRequests;
  }

  function statusClass(status) {
    return 'status-' + normalize(status).replace(/\s+/g, '-');
  }

  function renderOrders() {
    const content = $('#orders-content');
    content.replaceChildren();
    if (!myRequests.length) {
      content.append(make('p', 'Você ainda não enviou pedidos. Escolha um recurso no catálogo para começar.', 'empty-orders'));
      return;
    }
    for (const item of myRequests) {
      const row = make('article', undefined, 'order-row');
      const head = make('div', undefined, 'order-head');
      head.append(make('strong', item.resourceName), make('span', item.status, 'status ' + statusClass(item.status)));
      row.append(head);
      row.append(make('small', 'Quantidade ' + item.quantity + ' · ' + [item.area, item.category].filter(Boolean).join(' / ')));
      row.append(make('p', item.purpose, 'order-purpose'));
      if (item.start) row.append(make('small', formatDateTime(item.start) + ' até ' + formatDateTime(item.end)));
      row.append(make('small', 'Enviado em ' + formatDateTime(item.createdAt), 'order-date'));
      if (item.reviewedAt) row.append(make('small', 'Analisado em ' + formatDateTime(item.reviewedAt), 'order-date'));
      content.append(row);
    }
  }

  function openOrdersDialog(options = {}) {
    $('#orders-lead').textContent = options.sent
      ? 'Pedido enviado ao administrador. Acompanhe abaixo o andamento da sua solicitação.'
      : 'Veja aqui as solicitações que você enviou à administração.';
    renderOrders();
    if (!$('#orders').open) $('#orders').showModal();
  }

  async function openOrders() {
    if (!currentUser) return;
    const content = $('#orders-content');
    content.replaceChildren(make('p', 'Carregando pedidos…', 'empty-orders'));
    openOrdersDialog();
    try {
      await refreshMyRequests();
      renderOrders();
    } catch (error) {
      if (handleAuthFailure(error)) return;
      content.replaceChildren(make('p', error.message, 'form-error'));
    }
  }

  async function submitAuth(form, mode) {
    const data = Object.fromEntries(new FormData(form));
    const errorElement = mode === 'login' ? $('#login-error') : $('#register-error');
    showFormError(errorElement, '');
    const name = String(data.name || '').trim();
    const team = String(data.team || '').trim();
    const email = String(data.email || '').trim();
    const userPassword = String(data.password || '');
    const passwordConfirm = String(data.passwordConfirm || '');

    if (mode === 'register') {
      if (name.length < 2) return showFormError(errorElement, 'Informe seu nome completo.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showFormError(errorElement, 'Informe um e-mail válido.');
      if (userPassword.length < 8) return showFormError(errorElement, 'A senha precisa ter pelo menos 8 caracteres.');
      if (userPassword !== passwordConfirm) return showFormError(errorElement, 'As senhas não são iguais.');
    } else {
      if (!email) return showFormError(errorElement, 'Informe seu e-mail.');
      if (!userPassword) return showFormError(errorElement, 'Informe sua senha.');
    }

    const submit = form.querySelector('button[type="submit"]');
    const label = submit.textContent;
    submit.disabled = true;
    submit.textContent = mode === 'login' ? 'Entrando…' : 'Criando conta…';
    try {
      const result = mode === 'login'
        ? await request('/api/login', { method: 'POST', body: { email, password: userPassword } })
        : await request('/api/register', { method: 'POST', body: { name, email, team, password: userPassword } });
      currentUser = result.user;
      form.reset();
      if (currentUser.role === 'admin') {
        window.location.assign('admin.html');
        return;
      }
      showToast(mode === 'register'
        ? 'Conta criada com sucesso. Bem-vindo(a), ' + firstName(currentUser.name) + '!'
        : 'Bem-vindo(a), ' + firstName(currentUser.name) + '!');
      try {
        await loadSite();
      } catch (error) {
        if (!handleAuthFailure(error)) {
          currentUser = null;
          showAuthView('login');
          showFormError($('#login-error'), error.message);
        }
      }
    } catch (error) {
      if (mode === 'login' && error.status === 401) {
        showFormError(errorElement, 'E-mail ou senha inválidos.');
      } else {
        showFormError(errorElement, error.message);
      }
    } finally {
      submit.disabled = false;
      submit.textContent = label;
    }
  }

  async function logout() {
    const button = $('#logout');
    button.disabled = true;
    try {
      await request('/api/logout', { method: 'POST' });
    } catch (error) {
      if (error.status !== 401) {
        showToast(error.message);
        button.disabled = false;
        return;
      }
    }
    currentUser = null;
    myRequests = [];
    closeDialogs();
    showAuthView('login');
    showToast('Você saiu da sua conta.');
    button.disabled = false;
  }

  async function boot() {
    const params = new URLSearchParams(window.location.search);
    try {
      const result = await request('/api/me');
      if (!result.user) {
        showAuthView(params.get('cadastro') === '1' ? 'register' : 'login', { focus: false });
        if (params.get('login') === '1') showToast('Entre com sua conta para continuar.');
        return;
      }
      currentUser = result.user;
      await loadSite();
      if (params.get('negado') === '1') showToast('Acesso restrito a administradores.');
      if (params.has('login') || params.has('cadastro')) {
        window.history.replaceState(null, '', window.location.pathname + window.location.hash);
      }
    } catch (error) {
      currentUser = null;
      const mode = params.get('cadastro') === '1' ? 'register' : 'login';
      showAuthView(mode, { focus: false });
      if (params.get('login') === '1') showToast('Entre com sua conta para continuar.');
      if (error.status === 0) showFormError($('#login-error'), error.message);
      else if (error.status !== 401) showToast(error.message);
    }
  }

  $('#login-form').addEventListener('submit', event => {
    event.preventDefault();
    submitAuth(event.currentTarget, 'login');
  });
  $('#register-form').addEventListener('submit', event => {
    event.preventDefault();
    submitAuth(event.currentTarget, 'register');
  });
  document.querySelectorAll('[data-auth-tab]').forEach(button => {
    button.addEventListener('click', () => setAuthTab(button.dataset.authTab, { focus: false }));
  });
  $('#search').addEventListener('input', renderCatalog);
  $('#category-filter').addEventListener('change', event => {
    activeCategory = event.target.value;
    renderCatalog();
  });
  $('#open-auth').addEventListener('click', () => {
    if (currentUser) return;
    showAuthView('login');
    const card = document.querySelector('.auth-card');
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const input = $('#login-form').querySelector('input');
    if (input) input.focus({ preventScroll: true });
  });
  $('#open-orders').addEventListener('click', openOrders);
  $('#logout').addEventListener('click', logout);
  document.querySelectorAll('[data-close]').forEach(button => {
    button.addEventListener('click', () => {
      const dialog = button.closest('dialog');
      if (dialog) dialog.close();
    });
  });
  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    });
  });

  boot();
})();
