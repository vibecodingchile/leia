import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { initDb, query } from './db.js';
import { requireAuth, signToken } from './auth.js';

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '../frontend');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(frontendDir));

function mapRow(row) {
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));
}

function calcOverview(payload) {
  const vendorCoverage = payload.vendors.length ? Math.round((payload.vendors.filter(v => v.hasDpa).length / payload.vendors.length) * 100) : 0;
  const requestsOnTime = payload.privacyRequests.length ? Math.round((payload.privacyRequests.filter(r => r.status !== 'Vencida').length / payload.privacyRequests.length) * 100) : 100;
  const consentCoverage = payload.consents.length > 0 ? 100 : 55;
  const globalScore = Math.round((vendorCoverage + requestsOnTime + consentCoverage) / 3);
  return {
    globalScore,
    consents: payload.consents.length,
    privacyRequests: payload.privacyRequests.length,
    incidents: payload.incidents.length,
    vendorsWithoutDpa: payload.vendors.filter(v => !v.hasDpa).length,
    transfers: payload.vendors.filter(v => v.internationalTransfer).length
  };
}

function generateDocument(type, tenant, input = {}) {
  const docs = {
    'privacy-policy': {
      title: 'Política de Privacidad',
      content: `# Política de Privacidad\n\nResponsable: ${tenant.legalName}\nRUT: ${tenant.rut}\nCorreo de contacto: ${tenant.email}\n\n## Finalidades\n- Responder consultas legales.\n- Gestionar relación con clientes.\n- Cumplimiento normativo y seguridad.\n\n## Base de legitimación\n${input.legalBasis || 'Consentimiento y ejecución de medidas precontractuales.'}\n\n## Derechos de los titulares\nAcceso, rectificación, cancelación, oposición y demás derechos aplicables.\n\n## Canal de contacto\n${tenant.email}`
    },
    terms: {
      title: 'Términos y Condiciones',
      content: `# Términos y Condiciones\n\nServicio: ${input.serviceName || 'Plataforma Legal OS'}\nOperador: ${tenant.legalName}\n\nEl usuario se obliga a utilizar la plataforma conforme a la ley, sin ingresar datos sensibles innecesarios ni contenidos ilícitos.`
    },
    'consent-clause': {
      title: 'Cláusula de Consentimiento',
      content: `Autorizo a ${tenant.legalName} para tratar mis datos personales con la finalidad de ${input.purpose || 'responder mi consulta y gestionar el servicio solicitado'}, pudiendo revocar esta autorización cuando corresponda.`
    },
    dpa: {
      title: 'Acuerdo de Tratamiento de Datos',
      content: `# DPA\n\nEntre ${tenant.legalName} y ${input.vendorName || 'Proveedor'} se acuerda que el encargado tratará datos únicamente siguiendo instrucciones documentadas del responsable y aplicará medidas de seguridad técnicas y organizativas adecuadas.`
    },
    'arco-procedure': {
      title: 'Procedimiento de Derechos del Titular',
      content: `# Procedimiento ARCO\n\n1. Recepción por canal oficial.\n2. Verificación de identidad.\n3. Registro interno y cómputo de plazo.\n4. Respuesta fundada.\n5. Cierre y evidencia.`
    },
    'breach-protocol': {
      title: 'Protocolo de Brechas de Seguridad',
      content: `# Protocolo de Brechas\n\n1. Contención inmediata.\n2. Preservación de evidencia.\n3. Evaluación de impacto.\n4. Definición de notificaciones.\n5. Remediación y lecciones aprendidas.`
    },
    'internal-policy': {
      title: 'Política Interna de Protección de Datos',
      content: `# Política Interna\n\n${tenant.legalName} establece roles, medidas de seguridad, criterios de minimización, gestión de incidentes y control de proveedores para el cumplimiento continuo.`
    }
  };
  return docs[type] || null;
}

function answerChat(message) {
  const lower = String(message || '').toLowerCase();
  const sensitive = ['salud', 'biometr', 'relig', 'ideolog', 'vida sexual', 'sindicat', 'menor de edad'];
  if (sensitive.some(term => lower.includes(term))) {
    return {
      answer: 'Detecté una referencia a datos sensibles. Omite antecedentes sensibles o identificatorios y plantea la situación en términos generales antes de continuar.',
      citations: ['Buenas prácticas de minimización de datos'],
      risk: 'alto'
    };
  }
  if (lower.includes('marketing') || lower.includes('consent')) {
    return {
      answer: 'Para marketing, usa consentimiento específico, registro verificable, política visible y un mecanismo simple de baja. Evita mezclar este consentimiento con el estrictamente necesario para responder la consulta.',
      citations: ['Base de legitimación', 'Minimización y finalidad'],
      risk: 'medio'
    };
  }
  if (lower.includes('brecha') || lower.includes('incidente')) {
    return {
      answer: 'Ante una brecha, documenta cronología, datos comprometidos, medidas de contención, impacto y definición de notificaciones. No cierres el incidente sin evidencia de remediación.',
      citations: ['Gestión de incidentes', 'Seguridad de la información'],
      risk: 'alto'
    };
  }
  if (lower.includes('derecho') || lower.includes('acceso') || lower.includes('cancel')) {
    return {
      answer: 'Debes contar con un canal trazable para solicitudes de titulares, validación de identidad, cálculo de plazos, respuesta fundada y cierre con evidencia.',
      citations: ['Gestión de solicitudes', 'Trazabilidad'],
      risk: 'medio'
    };
  }
  return {
    answer: 'Para evaluar un caso de protección de datos, identifica finalidad, categorías de datos, base de legitimación, encargados, transferencias, plazo de conservación y medidas de seguridad.',
    citations: ['Evaluación básica de tratamiento'],
    risk: 'bajo'
  };
}

app.get('/api/health', async (_req, res) => {
  await query('SELECT 1');
  res.json({ ok: true, service: 'legal-os', database: 'connected' });
});

app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password || password.length < 8) {
    return res.status(400).json({ ok: false, error: 'Nombre, email y contraseña de al menos 8 caracteres son obligatorios.' });
  }
  const existing = await query('SELECT id FROM users WHERE email = $1', [email.toLowerCase()]);
  if (existing.rows.length) return res.status(409).json({ ok: false, error: 'El email ya existe.' });
  const hash = await bcrypt.hash(password, 10);
  const inserted = await query(
    'INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id, name, email, role',
    [name, email.toLowerCase(), hash, 'admin']
  );
  const user = inserted.rows[0];
  res.json({ ok: true, token: signToken(user), user });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  const result = await query('SELECT * FROM users WHERE email = $1', [String(email || '').toLowerCase()]);
  const user = result.rows[0];
  if (!user) return res.status(401).json({ ok: false, error: 'Credenciales inválidas.' });
  const valid = await bcrypt.compare(String(password || ''), user.password_hash);
  if (!valid) return res.status(401).json({ ok: false, error: 'Credenciales inválidas.' });
  res.json({ ok: true, token: signToken(user), user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  const me = await query('SELECT id, name, email, role, created_at FROM users WHERE id = $1', [req.user.sub]);
  res.json({ ok: true, user: mapRow(me.rows[0]) });
});

app.get('/api/tenant', requireAuth, async (_req, res) => {
  const result = await query('SELECT * FROM tenant_settings ORDER BY id ASC LIMIT 1');
  res.json(mapRow(result.rows[0]));
});

app.put('/api/tenant', requireAuth, async (req, res) => {
  const { companyName, legalName, rut, address, email } = req.body || {};
  const updated = await query(
    `UPDATE tenant_settings SET company_name=$1, legal_name=$2, rut=$3, address=$4, email=$5 WHERE id = (SELECT id FROM tenant_settings ORDER BY id ASC LIMIT 1)
     RETURNING *`,
    [companyName, legalName, rut, address, email]
  );
  res.json({ ok: true, item: mapRow(updated.rows[0]) });
});

app.get('/api/overview', requireAuth, async (_req, res) => {
  const [consents, privacyRequests, vendors, incidents] = await Promise.all([
    query('SELECT * FROM consents ORDER BY created_at DESC'),
    query('SELECT * FROM privacy_requests ORDER BY submitted_at DESC'),
    query('SELECT * FROM vendors ORDER BY id DESC'),
    query('SELECT * FROM incidents ORDER BY detected_at DESC')
  ]);
  res.json(calcOverview({
    consents: consents.rows.map(mapRow),
    privacyRequests: privacyRequests.rows.map(mapRow),
    vendors: vendors.rows.map(mapRow),
    incidents: incidents.rows.map(mapRow)
  }));
});

app.get('/api/consents', requireAuth, async (_req, res) => {
  const result = await query('SELECT * FROM consents ORDER BY created_at DESC');
  res.json(result.rows.map(mapRow));
});
app.post('/api/consents', requireAuth, async (req, res) => {
  const { name, email, legalQueryResponse, marketing } = req.body || {};
  const inserted = await query(
    `INSERT INTO consents (name, email, legal_query_response, marketing, ip_address, user_agent)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [name, email, !!legalQueryResponse, !!marketing, req.ip, req.get('user-agent') || 'unknown']
  );
  res.json({ ok: true, item: mapRow(inserted.rows[0]) });
});

app.get('/api/privacy-requests', requireAuth, async (_req, res) => {
  const result = await query('SELECT * FROM privacy_requests ORDER BY submitted_at DESC');
  res.json(result.rows.map(mapRow));
});
app.post('/api/privacy-requests', requireAuth, async (req, res) => {
  const { email, type, status, submittedAt, dueAt, notes } = req.body || {};
  const inserted = await query(
    `INSERT INTO privacy_requests (email, type, status, submitted_at, due_at, notes)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [email, type, status || 'Pendiente', submittedAt || new Date().toISOString().slice(0,10), dueAt, notes || '']
  );
  res.json({ ok: true, item: mapRow(inserted.rows[0]) });
});

app.get('/api/processing-activities', requireAuth, async (_req, res) => {
  const result = await query('SELECT * FROM processing_activities ORDER BY id DESC');
  res.json(result.rows.map(mapRow).map(r => ({ ...r, categories: String(r.categories).split(',').map(s => s.trim()) })));
});
app.post('/api/processing-activities', requireAuth, async (req, res) => {
  const { name, legalBasis, riskLevel, retentionPeriod, categories } = req.body || {};
  const inserted = await query(
    `INSERT INTO processing_activities (name, legal_basis, risk_level, retention_period, categories)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [name, legalBasis, riskLevel, retentionPeriod, Array.isArray(categories) ? categories.join(', ') : String(categories || '')]
  );
  const item = mapRow(inserted.rows[0]);
  item.categories = String(item.categories).split(',').map(s => s.trim()).filter(Boolean);
  res.json({ ok: true, item });
});

app.get('/api/vendors', requireAuth, async (_req, res) => {
  const result = await query('SELECT * FROM vendors ORDER BY id DESC');
  res.json(result.rows.map(mapRow));
});
app.post('/api/vendors', requireAuth, async (req, res) => {
  const { name, country, serviceType, hasDpa, internationalTransfer } = req.body || {};
  const inserted = await query(
    `INSERT INTO vendors (name, country, service_type, has_dpa, international_transfer)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [name, country, serviceType, !!hasDpa, !!internationalTransfer]
  );
  res.json({ ok: true, item: mapRow(inserted.rows[0]) });
});

app.get('/api/incidents', requireAuth, async (_req, res) => {
  const result = await query('SELECT * FROM incidents ORDER BY detected_at DESC');
  res.json(result.rows.map(mapRow));
});
app.post('/api/incidents', requireAuth, async (req, res) => {
  const { title, severity, status, description } = req.body || {};
  const inserted = await query(
    `INSERT INTO incidents (title, severity, status, description)
     VALUES ($1,$2,$3,$4) RETURNING *`,
    [title, severity, status || 'Abierto', description || '']
  );
  res.json({ ok: true, item: mapRow(inserted.rows[0]) });
});

app.get('/api/documents', requireAuth, async (_req, res) => {
  const result = await query('SELECT * FROM documents ORDER BY created_at DESC');
  res.json(result.rows.map(mapRow));
});
app.post('/api/documents/generate', requireAuth, async (req, res) => {
  const tenantRes = await query('SELECT * FROM tenant_settings ORDER BY id ASC LIMIT 1');
  const tenant = mapRow(tenantRes.rows[0]);
  const doc = generateDocument(req.body.type, tenant, req.body || {});
  if (!doc) return res.status(400).json({ ok: false, error: 'Tipo de documento no soportado.' });
  const inserted = await query('INSERT INTO documents (type, title, content) VALUES ($1,$2,$3) RETURNING *', [req.body.type, doc.title, doc.content]);
  res.json({ ok: true, item: mapRow(inserted.rows[0]) });
});

app.post('/api/chat', requireAuth, async (req, res) => {
  res.json(answerChat(req.body.message));
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'));
});

const port = Number(process.env.PORT || 3001);
initDb().then(() => {
  app.listen(port, () => console.log(`Legal OS running on http://localhost:${port}`));
}).catch(err => {
  console.error('Database init error', err);
  process.exit(1);
});
