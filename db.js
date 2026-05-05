import dotenv from 'dotenv';
import pkg from 'pg';
import bcrypt from 'bcryptjs';
import { newDb } from 'pg-mem';

dotenv.config();
const { Pool } = pkg;

const connectionString = process.env.DATABASE_URL || 'postgres://legalos:legalos@postgres:5432/legalos';

function buildPool() {
  if (connectionString.startsWith('memory://')) {
    const db = newDb();
    const adapter = db.adapters.createPg();
    return new adapter.Pool();
  }
  return new Pool({ connectionString });
}

export const pool = buildPool();

export async function query(text, params = []) {
  const result = await pool.query(text, params);
  return result;
}

export async function initDb() {
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tenant_settings (
      id SERIAL PRIMARY KEY,
      company_name TEXT NOT NULL,
      legal_name TEXT NOT NULL,
      rut TEXT NOT NULL,
      address TEXT NOT NULL,
      email TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS consents (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      legal_query_response BOOLEAN NOT NULL DEFAULT TRUE,
      marketing BOOLEAN NOT NULL DEFAULT FALSE,
      ip_address TEXT,
      user_agent TEXT,
      policy_version TEXT NOT NULL DEFAULT 'v2.0.0',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS privacy_requests (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL,
      type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pendiente',
      submitted_at DATE NOT NULL DEFAULT CURRENT_DATE,
      due_at DATE NOT NULL,
      notes TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS processing_activities (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      legal_basis TEXT NOT NULL,
      risk_level TEXT NOT NULL,
      retention_period TEXT NOT NULL,
      categories TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vendors (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      country TEXT NOT NULL,
      service_type TEXT NOT NULL,
      has_dpa BOOLEAN NOT NULL DEFAULT FALSE,
      international_transfer BOOLEAN NOT NULL DEFAULT FALSE
    );

    CREATE TABLE IF NOT EXISTS incidents (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Abierto',
      detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      description TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS documents (
      id SERIAL PRIMARY KEY,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const userCount = await query('SELECT COUNT(*)::int AS count FROM users');
  if (userCount.rows[0].count === 0) {
    const passwordHash = await bcrypt.hash(process.env.ADMIN_PASSWORD || 'Admin123!', 10);
    await query(
      'INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)',
      ['Administrador', process.env.ADMIN_EMAIL || 'admin@legalos.local', passwordHash, 'admin']
    );
  }

  const tenantCount = await query('SELECT COUNT(*)::int AS count FROM tenant_settings');
  if (tenantCount.rows[0].count === 0) {
    await query(
      `INSERT INTO tenant_settings (company_name, legal_name, rut, address, email)
       VALUES ($1, $2, $3, $4, $5)`,
      ['Legal OS', 'Legal OS SpA', '76.123.456-7', 'Santiago, Chile', 'contacto@legalos.local']
    );
  }

  const seedStatements = [
    ['SELECT COUNT(*)::int AS count FROM privacy_requests', `INSERT INTO privacy_requests (email, type, status, due_at, notes) VALUES
      ('cliente1@empresa.cl','Acceso','Pendiente', CURRENT_DATE + INTERVAL '20 day', 'Solicitud web'),
      ('cliente2@empresa.cl','Cancelación','En revisión', CURRENT_DATE + INTERVAL '15 day', 'Verificar identidad')`],
    ['SELECT COUNT(*)::int AS count FROM processing_activities', `INSERT INTO processing_activities (name, legal_basis, risk_level, retention_period, categories) VALUES
      ('Atención de consultas jurídicas','Consentimiento','Medio','24 meses','Nombre, Email, Consulta'),
      ('Gestión comercial opcional','Consentimiento','Bajo','12 meses','Email, Preferencias')`],
    ['SELECT COUNT(*)::int AS count FROM vendors', `INSERT INTO vendors (name, country, service_type, has_dpa, international_transfer) VALUES
      ('OpenAI','Estados Unidos','IA', true, true),
      ('AWS','Brasil / Estados Unidos','Infraestructura', true, true)`],
    ['SELECT COUNT(*)::int AS count FROM incidents', `INSERT INTO incidents (title, severity, status, description) VALUES
      ('Revisión de permisos del panel','Baja','Mitigado','Auditoría preventiva interna')`]
  ];

  for (const [countSql, insertSql] of seedStatements) {
    const countRes = await query(countSql);
    if (countRes.rows[0].count === 0) {
      await query(insertSql);
    }
  }
}
