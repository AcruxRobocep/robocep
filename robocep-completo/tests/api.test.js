'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../database');
const { start } = require('../server');

class Client {
  constructor(base) {
    this.base = base;
    this.cookie = '';
  }

  async request(route, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (this.cookie) headers.Cookie = this.cookie;
    const init = { method: options.method || 'GET', headers };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    const response = await fetch(this.base + route, init);
    const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    if (cookies.length) this.cookie = cookies[0].split(';')[0];
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { status: response.status, data, text, headers: response.headers };
  }
}

test('ROBOCEP: fluxo completo de contas, pedidos e administração', async t => {
  const app = await start({ port: 0, host: '127.0.0.1', db: store.openDatabase(':memory:') });
  const base = 'http://127.0.0.1:' + app.port;
  const anon = new Client(base);
  const maria = new Client(base);
  const admin = new Client(base);
  const joao = new Client(base);

  try {
    await t.test('arquivos públicos e bloqueio sem login', async () => {
      const home = await anon.request('/');
      assert.equal(home.status, 200);
      assert.match(home.text, /ROBOCEP/);
      assert.match(home.text, /Criar conta/);
      assert.doesNotMatch(home.text, /catalog\.js/);

      const adminPage = await anon.request('/admin.html');
      assert.equal(adminPage.status, 200);
      assert.match(adminPage.text, /Painel administrativo/);

      const anonymousMe = await anon.request('/api/me');
      assert.equal(anonymousMe.status, 200);
      assert.equal(anonymousMe.data.user, null);
      assert.equal((await anon.request('/api/catalog')).status, 401);
      assert.equal((await anon.request('/api/requests')).status, 401);
      assert.equal((await anon.request('/api/admin/users')).status, 401);
      assert.equal((await anon.request('/server.js')).status, 404);
      assert.equal((await anon.request('/data/robocep.db')).status, 404);
    });

    await t.test('cadastro obrigatório e sessão', async () => {
      const short = await maria.request('/api/register', {
        method: 'POST',
        body: { name: 'Maria Silva', email: 'maria@example.com', team: 'Equipe 1', password: '123' },
      });
      assert.equal(short.status, 400);

      const created = await maria.request('/api/register', {
        method: 'POST',
        body: { name: 'Maria Silva', email: 'MARIA@example.com', team: 'Equipe 1', password: 'senha1234' },
      });
      assert.equal(created.status, 201);
      assert.equal(created.data.user.email, 'maria@example.com');
      assert.equal(created.data.user.role, 'user');
      assert.equal(created.data.user.password_hash, undefined);
      assert.ok(maria.cookie.startsWith('robocep_session='));

      const me = await maria.request('/api/me');
      assert.equal(me.status, 200);
      assert.equal(me.data.user.name, 'Maria Silva');

      const duplicate = await anon.request('/api/register', {
        method: 'POST',
        body: { name: 'Outra Maria', email: 'maria@example.com', password: 'senha1234' },
      });
      assert.equal(duplicate.status, 409);
      assert.equal((await anon.request('/api/login', {
        method: 'POST', body: { email: 'maria@example.com', password: 'errada123' },
      })).status, 401);
    });

    await t.test('catálogo e pedidos do usuário', async () => {
      const catalog = await maria.request('/api/catalog');
      assert.equal(catalog.status, 200);
      assert.deepEqual(catalog.data.areas, ['Material', 'Espaço', 'Equipamento', 'Serviços']);
      assert.equal(catalog.data.categories.length, 11);
      assert.equal(catalog.data.resources.length, 104);
      const arduino = catalog.data.resources.find(resource => resource.name === 'Arduino Uno');
      assert.ok(arduino);
      assert.equal(arduino.category, 'Arduino');

      const invalidArea = await maria.request('/api/requests', {
        method: 'POST',
        body: { resourceId: arduino.id, quantity: 0, purpose: 'Aula' },
      });
      assert.equal(invalidArea.status, 400);

      const created = await maria.request('/api/requests', {
        method: 'POST',
        body: { resourceId: arduino.id, quantity: 2, purpose: 'Aula de robótica' },
      });
      assert.equal(created.status, 201);
      assert.equal(created.data.request.status, 'Pendente');
      assert.equal(created.data.request.requester, 'Maria Silva');
      assert.equal(created.data.request.email, 'maria@example.com');
      assert.equal(created.data.request.team, 'Equipe 1');

      const room = catalog.data.resources.find(resource => resource.name === 'Sala de aula');
      const missingDates = await maria.request('/api/requests', {
        method: 'POST',
        body: { resourceId: room.id, quantity: 1, purpose: 'Reunião' },
      });
      assert.equal(missingDates.status, 400);
      const invalidDates = await maria.request('/api/requests', {
        method: 'POST',
        body: {
          resourceId: room.id, quantity: 1, purpose: 'Reunião',
          start: '2026-12-22T10:00', end: '2026-12-22T09:00',
        },
      });
      assert.equal(invalidDates.status, 400);
      const scheduled = await maria.request('/api/requests', {
        method: 'POST',
        body: {
          resourceId: room.id, quantity: 1, purpose: 'Reunião',
          start: '2026-12-22T10:00', end: '2026-12-22T12:00',
        },
      });
      assert.equal(scheduled.status, 201);

      const mine = await maria.request('/api/my-requests');
      assert.equal(mine.status, 200);
      assert.equal(mine.data.requests.length, 2);
      assert.equal((await maria.request('/api/requests')).status, 403);
      assert.equal((await maria.request('/api/admin/users')).status, 403);
    });

    await t.test('login do administrador e análise dos pedidos', async () => {
      assert.equal((await admin.request('/api/login', {
        method: 'POST', body: { email: 'tomagro@yahoo.com.br', password: 'senha-errada' },
      })).status, 401);

      const login = await admin.request('/api/login', {
        method: 'POST', body: { email: 'tomagro@yahoo.com.br', password: 'robocep15' },
      });
      assert.equal(login.status, 200);
      assert.equal(login.data.user.role, 'admin');

      const requests = await admin.request('/api/requests');
      assert.equal(requests.status, 200);
      assert.equal(requests.data.requests.length, 2);
      const arduinoRequest = requests.data.requests.find(request => request.resourceName === 'Arduino Uno');
      assert.ok(arduinoRequest);

      const approved = await admin.request('/api/requests/' + encodeURIComponent(arduinoRequest.id), {
        method: 'PATCH', body: { status: 'Aprovada' },
      });
      assert.equal(approved.status, 200);
      assert.equal(approved.data.request.status, 'Aprovada');
      assert.ok(approved.data.request.reviewedAt);

      const invalidStatus = await admin.request('/api/requests/' + encodeURIComponent(arduinoRequest.id), {
        method: 'PATCH', body: { status: 'Qualquer' },
      });
      assert.equal(invalidStatus.status, 400);

      const mine = await maria.request('/api/my-requests');
      assert.equal(mine.data.requests.find(request => request.id === arduinoRequest.id).status, 'Aprovada');
    });

    await t.test('categorias, itens e campos personalizados', async () => {
      const category = await admin.request('/api/admin/categories', {
        method: 'POST', body: { name: 'Impressão 3D', area: 'Equipamento' },
      });
      assert.equal(category.status, 201);
      const categoryId = category.data.category.id;
      assert.equal((await admin.request('/api/admin/categories', {
        method: 'POST', body: { name: 'impressão 3d', area: 'Equipamento' },
      })).status, 409);

      const invalidField = await admin.request('/api/admin/resources', {
        method: 'POST',
        body: {
          name: 'Filamento PLA', area: 'Equipamento', categoryId, group: 'Insumos',
          customFields: [{ label: '', value: '1,75 mm' }],
        },
      });
      assert.equal(invalidField.status, 400);

      const created = await admin.request('/api/admin/resources', {
        method: 'POST',
        body: {
          name: 'Filamento PLA', area: 'Equipamento', categoryId, group: 'Insumos',
          customFields: [
            { label: 'Diâmetro', value: '1,75 mm' },
            { label: 'Cor', value: 'Preto' },
          ],
        },
      });
      assert.equal(created.status, 201);
      const resourceId = created.data.resource.id;
      assert.equal(created.data.resource.customFields.length, 2);
      assert.equal(created.data.resource.category, 'Impressão 3D');

      const duplicate = await admin.request('/api/admin/resources', {
        method: 'POST',
        body: { name: 'filamento pla', area: 'Equipamento', categoryId, group: '', customFields: [] },
      });
      assert.equal(duplicate.status, 409);

      const updated = await admin.request('/api/admin/resources/' + encodeURIComponent(resourceId), {
        method: 'PUT',
        body: {
          name: 'Filamento PLA Premium', area: 'Equipamento', categoryId, group: 'Insumos',
          customFields: [{ label: 'Diâmetro', value: '1,75 mm' }],
        },
      });
      assert.equal(updated.status, 200);
      assert.equal(updated.data.resource.name, 'Filamento PLA Premium');
      assert.deepEqual(updated.data.resource.customFields, [{ label: 'Diâmetro', value: '1,75 mm' }]);

      const catalog = await maria.request('/api/catalog');
      assert.ok(catalog.data.resources.some(resource => resource.id === resourceId));

      const moved = await admin.request('/api/admin/categories/' + encodeURIComponent(categoryId), { method: 'DELETE' });
      assert.equal(moved.status, 200);
      assert.equal(moved.data.moved, 1);
      assert.equal(moved.data.fallback.name, 'Sem categoria');
      const fallbackId = moved.data.fallback.id;

      const fallback = await admin.request('/api/admin/categories/' + encodeURIComponent(fallbackId), { method: 'DELETE' });
      assert.equal(fallback.status, 409);

      const recategorized = await maria.request('/api/catalog');
      assert.equal(recategorized.data.resources.find(resource => resource.id === resourceId).category, 'Sem categoria');

      const emptyCategory = await admin.request('/api/admin/categories', {
        method: 'POST', body: { name: 'Categoria vazia', area: 'Material' },
      });
      assert.equal((await admin.request('/api/admin/categories/' + encodeURIComponent(emptyCategory.data.category.id), {
        method: 'DELETE',
      })).status, 200);

      const removed = await admin.request('/api/admin/resources/' + encodeURIComponent(resourceId), { method: 'DELETE' });
      assert.equal(removed.status, 200);
      const after = await maria.request('/api/catalog');
      assert.ok(!after.data.resources.some(resource => resource.id === resourceId));
    });

    await t.test('concessão e remoção de administrador', async () => {
      const created = await joao.request('/api/register', {
        method: 'POST',
        body: { name: 'João Pereira', email: 'joao@example.com', team: 'Equipe 2', password: 'senha1234' },
      });
      assert.equal(created.status, 201);
      const users = await admin.request('/api/admin/users');
      const joaoUser = users.data.users.find(user => user.email === 'joao@example.com');
      assert.ok(joaoUser);

      assert.equal((await joao.request('/api/requests')).status, 403);
      const promoted = await admin.request('/api/admin/users/' + encodeURIComponent(joaoUser.id), {
        method: 'PATCH', body: { role: 'admin' },
      });
      assert.equal(promoted.status, 200);
      assert.equal(promoted.data.user.role, 'admin');
      assert.equal((await joao.request('/api/requests')).status, 200);
      assert.equal((await joao.request('/api/admin/users')).status, 200);

      const self = await joao.request('/api/admin/users/' + encodeURIComponent(joaoUser.id), {
        method: 'PATCH', body: { role: 'user' },
      });
      assert.equal(self.status, 400);

      const demoted = await admin.request('/api/admin/users/' + encodeURIComponent(joaoUser.id), {
        method: 'PATCH', body: { role: 'user' },
      });
      assert.equal(demoted.status, 200);
      assert.equal((await joao.request('/api/requests')).status, 403);
    });

    await t.test('encerramento de sessão', async () => {
      const oldCookie = admin.cookie;
      const logout = await admin.request('/api/logout', { method: 'POST' });
      assert.equal(logout.status, 200);
      const afterLogout = await admin.request('/api/me');
      assert.equal(afterLogout.status, 200);
      assert.equal(afterLogout.data.user, null);

      const reuse = await fetch(base + '/api/me', { headers: { Cookie: oldCookie } });
      assert.equal(reuse.status, 200);
      assert.equal((await reuse.json()).user, null);
    });
  } finally {
    app.server.closeAllConnections?.();
    await new Promise(resolve => app.server.close(resolve));
    app.db.close();
  }
});
