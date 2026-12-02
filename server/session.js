// Sesion del navegador guardada en el servidor. La cookie solo lleva un valor
// aleatorio (32 bytes); en la base se guarda su SHA-256. La cookie es
// HttpOnly + Secure + SameSite=Lax: el JavaScript de la pagina nunca la ve y
// no hay tokens en localStorage ni en la URL.

import crypto from 'node:crypto'
import { callProcedure } from './db.js'
import { SESSION_HOURS } from './ssoConfig.js'

const SECURE = process.env.SESSION_COOKIE_SECURE !== 'false'
// __Host-: el navegador exige Secure, Path=/ y sin Domain (no se comparte con subdominios).
export const SESSION_COOKIE = SECURE ? '__Host-fractal_sid' : 'fractal_sid'

export function cookieOptions(maxAgeMs) {
  return { httpOnly: true, secure: SECURE, sameSite: 'lax', path: '/', ...(maxAgeMs ? { maxAge: maxAgeMs } : {}) }
}

export function readCookie(req, name) {
  const header = req.headers.cookie
  if (!header) return null
  for (const part of header.split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    if (part.slice(0, i).trim() === name) {
      const value = part.slice(i + 1).trim()
      return /^[A-Za-z0-9_-]{20,200}$/.test(value) ? value : null
    }
  }
  return null
}

export const randomHandle = () => crypto.randomBytes(32).toString('base64url')
export const hashHandle = (value) => crypto.createHash('sha256').update(value).digest('hex')

// Almacen por defecto: procedimientos almacenados (la app solo tiene EXECUTE).
export const dbSessionStore = {
  async create(row) {
    await callProcedure('sp_session_create', {
      p_id_hash: row.idHash, p_user_id: row.userId, p_tenant_id: row.tenantId ?? null, p_role_code: row.roleCode,
      p_auth_method: row.authMethod, p_id_token: row.idToken ?? null, p_ttl_minutes: row.ttlMinutes,
      p_ip: row.ip ?? null, p_user_agent: row.userAgent ?? null, p_replace_hash: row.replaceHash ?? null,
    })
  },
  async get(idHash) {
    const [row] = await callProcedure('sp_session_get', { p_id_hash: idHash })
    return row || null
  },
  async setRole(idHash, { tenantId, roleCode, baseRoleCode, baseTenantId }) {
    await callProcedure('sp_session_set_role', {
      p_id_hash: idHash, p_tenant_id: tenantId ?? null, p_role_code: roleCode, p_base_role_code: baseRoleCode ?? null, p_base_tenant_id: baseTenantId ?? null,
    })
  },
  async remove(idHash) {
    const [row] = await callProcedure('sp_session_delete', { p_id_hash: idHash })
    return row || null
  },
}

const logo = (p) => (p ? `/uploads/${p}` : null)

// Fila de sesion -> req.user (misma forma que tenia el JWT) + perfil para la pantalla.
export function sessionToUser(row) {
  return {
    id: Number(row.user_id),
    tenantId: row.tenant_id != null ? Number(row.tenant_id) : null,
    roleCode: row.role_code,
    fullName: row.full_name,
    baseRoleCode: row.base_role_code ?? null,
    baseTenantId: row.base_role_code ? (row.base_tenant_id != null ? Number(row.base_tenant_id) : null) : null,
    authMethod: row.auth_method,
  }
}

export function sessionProfile(row) {
  const user = sessionToUser(row)
  const profile = {
    id: user.id, tenantId: user.tenantId, fullName: row.full_name, email: row.email, roleCode: user.roleCode,
    mustChangePassword: Boolean(row.must_change_password), tenantLogoUrl: logo(row.tenant_logo_path), tenantBrandColor: row.tenant_brand_color || null,
    authMethod: row.auth_method,
  }
  const baseProfile = user.baseRoleCode
    ? { ...profile, roleCode: user.baseRoleCode, tenantId: user.baseTenantId, tenantLogoUrl: logo(row.base_tenant_logo_path), tenantBrandColor: row.base_tenant_brand_color || null }
    : null
  return { user: profile, baseProfile }
}

export function createSessionManager({ store = dbSessionStore, ttlMinutes = SESSION_HOURS * 60 } = {}) {
  return {
    store,
    ttlMinutes,
    // Crea la sesion y SIEMPRE con un ID nuevo (regeneracion al loguear):
    // la sesion anterior de este navegador, si habia, se elimina.
    async start(req, res, { userId, tenantId, roleCode, authMethod, idToken = null }) {
      const previous = readCookie(req, SESSION_COOKIE)
      const handle = randomHandle()
      await store.create({
        idHash: hashHandle(handle), userId, tenantId, roleCode, authMethod, idToken, ttlMinutes,
        ip: req.ip, userAgent: req.headers['user-agent'] || null, replaceHash: previous ? hashHandle(previous) : null,
      })
      res.cookie(SESSION_COOKIE, handle, cookieOptions(ttlMinutes * 60 * 1000))
    },
    async load(req) {
      const handle = readCookie(req, SESSION_COOKIE)
      if (!handle) return null
      const idHash = hashHandle(handle)
      const row = await store.get(idHash)
      return row ? { idHash, row } : null
    },
    async end(req, res) {
      const handle = readCookie(req, SESSION_COOKIE)
      res.clearCookie(SESSION_COOKIE, cookieOptions())
      if (!handle) return null
      return store.remove(hashHandle(handle))
    },
  }
}

export const sessions = createSessionManager()
