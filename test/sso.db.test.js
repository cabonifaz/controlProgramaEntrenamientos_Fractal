// Prueba de integracion de los procedimientos del SSO contra una base real
// (staging). Crea un tenant y usuarios @example.com temporales y los borra al
// terminar. Solo corre con RUN_DB_TESTS=1:
//   RUN_DB_TESTS=1 npm run test:db
// Usa la credencial de migracion (.env) solo para crear y borrar los datos de prueba.

import 'dotenv/config'
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import mysql from 'mysql2/promise'

const enabled = process.env.RUN_DB_TESTS === '1'
const tag = crypto.randomBytes(4).toString('hex')
const SSO_TENANT = `sso-test-${tag}`
let admin
let app
let tenantId
const ids = {}

const call = async (name, params) => {
  const [rows] = await app.query(`CALL ${name}(${params.map(() => '?').join(', ')})`, params)
  return Array.isArray(rows) ? rows[0] : rows
}
const hash = () => crypto.randomBytes(32).toString('hex')

before(async () => {
  if (!enabled) return
  const common = { host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), database: process.env.DB_NAME, dateStrings: true }
  admin = await mysql.createConnection({ ...common, user: process.env.MIGRATION_DB_USER, password: process.env.MIGRATION_DB_PASSWORD })
  app = await mysql.createConnection({ ...common, user: process.env.DB_USER, password: process.env.DB_PASSWORD })
  const role = async (code) => (await admin.query("SELECT v.id FROM master_catalog_values v JOIN master_catalogs c ON c.id = v.catalog_id WHERE c.code = 'ROLE' AND v.code = ?", [code]))[0][0].id
  const [[status]] = await admin.query("SELECT v.id FROM master_catalog_values v JOIN master_catalogs c ON c.id = v.catalog_id WHERE c.code = 'TENANT_STATUS' AND v.code = 'active'")
  const [t] = await admin.query('INSERT INTO tenants (name, slug, sso_tenant_id, timezone, status_id) VALUES (?, ?, ?, ?, ?)', [`SSO test ${tag}`, `sso-test-${tag}`, SSO_TENANT, 'America/Lima', status.id])
  tenantId = t.insertId
  const addUser = async (key, roleCode, active, tenant = tenantId) => {
    const [r] = await admin.query('INSERT INTO users (tenant_id, full_name, email, password_hash, role_id, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [tenant, `SSO ${key}`, `sso-${key}-${tag}@example.com`, '', await role(roleCode), active])
    ids[key] = r.insertId
  }
  await addUser('admin', 'tenant_admin', true)
  await addUser('student', 'student', true)
  await addUser('off', 'student', false)
})

after(async () => {
  if (!enabled) return
  const userIds = Object.values(ids)
  if (userIds.length) {
    await admin.query('DELETE FROM user_sessions WHERE user_id IN (?)', [userIds])
    await admin.query('DELETE FROM login_audit WHERE user_id IN (?)', [userIds])
    await admin.query('DELETE FROM users WHERE id IN (?)', [userIds])
  }
  if (tenantId) await admin.query('DELETE FROM tenants WHERE id = ?', [tenantId])
  const [[left]] = await admin.query("SELECT (SELECT COUNT(*) FROM users WHERE email LIKE ?) + (SELECT COUNT(*) FROM tenants WHERE slug = ?) AS n", [`%-${tag}@example.com`, `sso-test-${tag}`])
  console.log(`limpieza: quedan ${left.n} registros de prueba`)
  await admin.end()
  await app.end()
})

const email = (key) => `sso-${key}-${tag}@example.com`

test('sp_sso_resolve_login: encuentra por correo + tenant y vincula el sub', { skip: !enabled }, async () => {
  const [r] = await call('sp_sso_resolve_login', [`sub-a-${tag}`, email('admin'), SSO_TENANT, null])
  assert.equal(r.result, 'ok')
  assert.equal(r.role_code, 'tenant_admin')
  const [[u]] = await admin.query('SELECT sso_subject FROM users WHERE id = ?', [ids.admin])
  assert.equal(u.sso_subject, `sub-a-${tag}`)
  // Por sub, aunque el correo del Baul cambie
  const [again] = await call('sp_sso_resolve_login', [`sub-a-${tag}`, `otro-${tag}@example.com`, SSO_TENANT, null])
  assert.equal(again.result, 'ok')
  assert.equal(Number(again.user_id), ids.admin)
})

test('sp_sso_resolve_login: otro tenant, inexistente, inactivo y sub en conflicto', { skip: !enabled }, async () => {
  assert.equal((await call('sp_sso_resolve_login', [`sub-s-${tag}`, email('student'), 'otro-tenant', null]))[0].result, 'tenant_mismatch')
  const [[u]] = await admin.query('SELECT sso_subject FROM users WHERE id = ?', [ids.student])
  assert.equal(u.sso_subject, null, 'no vincula con tenant distinto')
  assert.equal((await call('sp_sso_resolve_login', [`sub-n-${tag}`, `nadie-${tag}@example.com`, SSO_TENANT, null]))[0].result, 'not_found')
  assert.equal((await call('sp_sso_resolve_login', [`sub-o-${tag}`, email('off'), SSO_TENANT, null]))[0].result, 'inactive')
  assert.equal((await call('sp_sso_resolve_login', [`sub-z-${tag}`, email('admin'), SSO_TENANT, null]))[0].result, 'subject_conflict')
})

test('sp_sso_access_lookup: exists/active/role sin delatar otros tenants', { skip: !enabled }, async () => {
  const [a] = await call('sp_sso_access_lookup', [email('admin'), SSO_TENANT, null])
  assert.deepEqual([Number(a.user_exists), Number(a.user_active), a.role_code], [1, 1, 'tenant_admin'])
  const [b] = await call('sp_sso_access_lookup', [email('admin'), 'otro-tenant', null])
  assert.deepEqual([Number(b.user_exists), Number(b.user_active), b.role_code], [0, 0, null])
  const [c] = await call('sp_sso_access_lookup', [`nadie-${tag}@example.com`, SSO_TENANT, null])
  assert.deepEqual([Number(c.user_exists), Number(c.user_active), c.role_code], [0, 0, null])
  const [d] = await call('sp_sso_access_lookup', [email('off'), SSO_TENANT, null])
  assert.deepEqual([Number(d.user_exists), Number(d.user_active), d.role_code], [1, 0, 'student'])
})

test('sesiones: crear, regenerar, modo alumno, cambio de rol y cierre', { skip: !enabled }, async () => {
  const h1 = hash()
  await call('sp_session_create', [h1, ids.student, tenantId, 'student', 'sso', 'idtoken-prueba', 480, '127.0.0.1', 'test', null])
  assert.equal((await call('sp_session_get', [h1]))[0].role_code, 'student')
  // Regenerar: la nueva reemplaza a la anterior
  const h2 = hash()
  await call('sp_session_create', [h2, ids.student, tenantId, 'student', 'sso', 'idtoken-prueba', 480, '127.0.0.1', 'test', h1])
  assert.equal((await call('sp_session_get', [h1])).length, 0)
  assert.equal((await call('sp_session_get', [h2])).length, 1)
  // Si el admin le cambia el rol, la sesion deja de valer
  await admin.query("UPDATE users SET role_id = (SELECT v.id FROM master_catalog_values v JOIN master_catalogs c ON c.id = v.catalog_id WHERE c.code = 'ROLE' AND v.code = 'instructor') WHERE id = ?", [ids.student])
  assert.equal((await call('sp_session_get', [h2])).length, 0)
  // Cierre: devuelve el id_token para el logout del SSO y borra la sesion
  const [closed] = await call('sp_session_delete', [h2])
  assert.equal(closed.auth_method, 'sso')
  assert.equal(closed.id_token, 'idtoken-prueba')
  // Modo alumno sobre una sesion de admin
  const h3 = hash()
  await call('sp_session_create', [h3, ids.admin, tenantId, 'tenant_admin', 'password', null, 480, null, null, null])
  await call('sp_session_set_role', [h3, tenantId, 'student', 'tenant_admin', tenantId])
  const [m] = await call('sp_session_get', [h3])
  assert.equal(m.role_code, 'student')
  assert.equal(m.base_role_code, 'tenant_admin')
  // Usuario desactivado: la sesion deja de valer
  await admin.query('UPDATE users SET is_active = FALSE WHERE id = ?', [ids.admin])
  assert.equal((await call('sp_session_get', [h3])).length, 0)
  await admin.query('UPDATE users SET is_active = TRUE WHERE id = ?', [ids.admin])
  // Vencida
  const h4 = hash()
  await call('sp_session_create', [h4, ids.admin, tenantId, 'tenant_admin', 'sso', null, 0, null, null, null])
  assert.equal((await call('sp_session_get', [h4])).length, 0)
})

test('login en curso (state/nonce/PKCE) se usa una sola vez', { skip: !enabled }, async () => {
  const h = hash()
  await call('sp_sso_request_create', [h, 'state-x', 'nonce-x', 'verifier-x', '/programas', 10])
  const [first] = await call('sp_sso_request_take', [h])
  assert.equal(first.state, 'state-x')
  assert.equal((await call('sp_sso_request_take', [h])).length, 0)
})

test('sp_tenants_set_sso: solo super_admin y sin repetir el ID', { skip: !enabled }, async () => {
  await assert.rejects(call('sp_tenants_set_sso', ['tenant_admin', tenantId, 'x']), /not_authorized/)
  const [[other]] = await admin.query('SELECT id FROM tenants WHERE id <> ? AND is_deleted = FALSE LIMIT 1', [tenantId])
  await assert.rejects(call('sp_tenants_set_sso', ['super_admin', other.id, SSO_TENANT]), /sso_tenant_in_use/)
  await call('sp_tenants_set_sso', ['super_admin', tenantId, SSO_TENANT])
})
