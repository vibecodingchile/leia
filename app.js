const state = { token: localStorage.getItem('legalos_token') || '', user: null, tenant: null };

const authView = document.getElementById('auth-view');
const appView = document.getElementById('app-view');
const authMessage = document.getElementById('auth-message');

function setMessage(text, isError = false) {
  authMessage.textContent = text;
  authMessage.style.color = isError ? '#ff9ea5' : '';
}

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, { ...options, headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Error inesperado');
  return data;
}

function switchAuthTab(tab) {
  document.querySelectorAll('.auth-tab').forEach(btn => btn.classList.toggle('active', btn.dataset.auth === tab));
  document.getElementById('login-form').classList.toggle('hidden', tab !== 'login');
  document.getElementById('register-form').classList.toggle('hidden', tab !== 'register');
}

document.querySelectorAll('.auth-tab').forEach(btn => btn.addEventListener('click', () => switchAuthTab(btn.dataset.auth)));

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  try {
    const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: form.get('email'), password: form.get('password') }) });
    handleAuth(data);
  } catch (err) { setMessage(err.message, true); }
});

document.getElementById('register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  try {
    const data = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ name: form.get('name'), email: form.get('email'), password: form.get('password') }) });
    handleAuth(data);
  } catch (err) { setMessage(err.message, true); }
});

function handleAuth(data) {
  state.token = data.token;
  localStorage.setItem('legalos_token', state.token);
  state.user = data.user;
  showApp();
}

function badge(type, text) { return `<span class="badge ${type}">${text}</span>`; }

function appendChat(role, text, citations = []) {
  const log = document.getElementById('chat-log');
  const div = document.createElement('div');
  div.className = `msg ${role}`;
  div.innerHTML = `<strong>${role === 'user' ? 'Tú' : 'Asistente'}:</strong> ${text}${citations.length ? `<div class="muted">${citations.join(' · ')}</div>` : ''}`;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

function renderList(id, items, renderFn) {
  const el = document.getElementById(id);
  if (!items.length) { el.innerHTML = '<p class="muted">Sin registros.</p>'; return; }
  el.innerHTML = items.map(renderFn).join('');
}

async function loadOverview() {
  const data = await api('/api/overview');
  document.getElementById('overview-cards').innerHTML = [
    ['Compliance score', `${data.globalScore}%`],
    ['Consentimientos', data.consents],
    ['Solicitudes', data.privacyRequests],
    ['Incidentes', data.incidents],
    ['Sin DPA', data.vendorsWithoutDpa],
    ['Transferencias', data.transfers]
  ].map(([label, value]) => `<div class="card"><div class="muted">${label}</div><div class="stat">${value}</div></div>`).join('');
}

async function loadTenant() {
  const tenant = await api('/api/tenant');
  state.tenant = tenant;
  document.getElementById('tenant-subtitle').textContent = `${tenant.legalName} · ${tenant.email}`;
  const form = document.getElementById('tenant-form');
  Object.entries(tenant).forEach(([key, value]) => { if (form.elements[key]) form.elements[key].value = value; });
}

async function loadConsents() {
  const items = await api('/api/consents');
  renderList('consents-list', items, item => `<div class="list-item"><strong>${item.name}</strong><br><span class="muted">${item.email}</span><br>${item.legalQueryResponse ? badge('ok','Consulta') : ''}${item.marketing ? badge('ok','Marketing') : badge('warn','Sin marketing')}<div class="muted">${new Date(item.createdAt).toLocaleString()}</div></div>`);
}
async function loadRequests() {
  const items = await api('/api/privacy-requests');
  renderList('requests-list', items, item => `<div class="list-item"><strong>${item.type}</strong> ${badge(item.status === 'Respondida' ? 'ok' : 'warn', item.status)}<br><span class="muted">${item.email}</span><br><span class="muted">Vence: ${item.dueAt}</span><br><span class="muted">${item.notes || ''}</span></div>`);
}
async function loadActivities() {
  const items = await api('/api/processing-activities');
  renderList('activities-list', items, item => `<div class="list-item"><strong>${item.name}</strong><br><span class="muted">Base: ${item.legalBasis}</span><br><span class="muted">Riesgo: ${item.riskLevel}</span><br><span class="muted">Categorías: ${item.categories.join(', ')}</span></div>`);
}
async function loadVendors() {
  const items = await api('/api/vendors');
  renderList('vendors-list', items, item => `<div class="list-item"><strong>${item.name}</strong> ${item.hasDpa ? badge('ok','DPA') : badge('danger','Sin DPA')}<br><span class="muted">${item.country}</span><br><span class="muted">${item.serviceType}</span><br><span class="muted">Transferencia: ${item.internationalTransfer ? 'Sí' : 'No'}</span></div>`);
}
async function loadIncidents() {
  const items = await api('/api/incidents');
  renderList('incidents-list', items, item => `<div class="list-item"><strong>${item.title}</strong> ${badge(item.status === 'Cerrado' ? 'ok' : 'warn', item.status)}<br><span class="muted">Severidad: ${item.severity}</span><br><span class="muted">${item.description || ''}</span></div>`);
}
async function loadDocuments() {
  const items = await api('/api/documents');
  renderList('documents-list', items, item => `<div class="list-item"><strong>${item.title}</strong><br><span class="muted">${new Date(item.createdAt).toLocaleString()}</span></div>`);
}

async function showApp() {
  authView.classList.add('hidden');
  appView.classList.remove('hidden');
  const me = await api('/api/auth/me');
  state.user = me.user;
  document.getElementById('current-user').textContent = `${me.user.name} · ${me.user.email}`;
  await Promise.all([loadTenant(), loadOverview(), loadConsents(), loadRequests(), loadActivities(), loadVendors(), loadIncidents(), loadDocuments()]);
  if (!document.getElementById('chat-log').children.length) appendChat('bot', 'Asistente listo. Describe tu caso sin incluir datos sensibles innecesarios.');
}

document.querySelectorAll('.nav-btn').forEach(btn => btn.addEventListener('click', () => {
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.content .tab').forEach(t => t.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById(btn.dataset.tab).classList.add('active');
}));

document.getElementById('logout').addEventListener('click', () => {
  localStorage.removeItem('legalos_token');
  location.reload();
});

document.getElementById('tenant-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  await api('/api/tenant', { method: 'PUT', body: JSON.stringify(Object.fromEntries(form.entries())) });
  await loadTenant();
});

function attachSubmit(formId, handler) {
  document.getElementById(formId).addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    await handler(form);
    e.target.reset();
  });
}
attachSubmit('consent-form', async form => { await api('/api/consents', { method: 'POST', body: JSON.stringify({ name: form.get('name'), email: form.get('email'), legalQueryResponse: !!form.get('legalQueryResponse'), marketing: !!form.get('marketing') }) }); await loadConsents(); await loadOverview(); });
attachSubmit('request-form', async form => { await api('/api/privacy-requests', { method: 'POST', body: JSON.stringify(Object.fromEntries(form.entries())) }); await loadRequests(); await loadOverview(); });
attachSubmit('activity-form', async form => { const payload = Object.fromEntries(form.entries()); payload.categories = String(payload.categories || '').split(',').map(s => s.trim()).filter(Boolean); await api('/api/processing-activities', { method: 'POST', body: JSON.stringify(payload) }); await loadActivities(); });
attachSubmit('vendor-form', async form => { await api('/api/vendors', { method: 'POST', body: JSON.stringify({ name: form.get('name'), country: form.get('country'), serviceType: form.get('serviceType'), hasDpa: !!form.get('hasDpa'), internationalTransfer: !!form.get('internationalTransfer') }) }); await loadVendors(); await loadOverview(); });
attachSubmit('incident-form', async form => { await api('/api/incidents', { method: 'POST', body: JSON.stringify(Object.fromEntries(form.entries())) }); await loadIncidents(); await loadOverview(); });

document.getElementById('generate-document').addEventListener('click', async () => {
  const type = document.getElementById('document-type').value;
  const data = await api('/api/documents/generate', { method: 'POST', body: JSON.stringify({ type }) });
  document.getElementById('document-preview').textContent = data.item.content;
  await loadDocuments();
});

document.getElementById('send-chat').addEventListener('click', async () => {
  const input = document.getElementById('chat-input');
  const message = input.value.trim();
  if (!message) return;
  appendChat('user', message);
  input.value = '';
  const data = await api('/api/chat', { method: 'POST', body: JSON.stringify({ message }) });
  appendChat('bot', data.answer, data.citations || []);
});

(async function init() {
  if (state.token) {
    try { await showApp(); return; } catch (_) { localStorage.removeItem('legalos_token'); state.token = ''; }
  }
  authView.classList.remove('hidden');
})();
