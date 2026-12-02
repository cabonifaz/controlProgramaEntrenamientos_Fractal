// Almacenes en memoria para las pruebas, con las mismas reglas que los
// procedimientos sp_sso_resolve_login / sp_sso_access_lookup / sp_session_*.
// (test/sso.db.test.js prueba los procedimientos reales contra la base.)

export function createMemoryWorld({ tenants = [], users = [] } = {}) {
  const world = { tenants, users, audits: [], requests: new Map(), sessions: new Map() }

  const tenantOf = (u) => world.tenants.find((t) => t.id === u.tenant_id) || null
  const tenantMatches = (u, ssoTenantId, superadminTenantId) => (u.role_code === 'super_admin'
    ? Boolean(superadminTenantId) && ssoTenantId === superadminTenantId
    : Boolean(tenantOf(u)?.sso_tenant_id) && tenantOf(u).sso_tenant_id === ssoTenantId)
  const isActive = (u) => u.is_active && (!tenantOf(u) || tenantOf(u).active)

  world.ssoStore = {
    async resolveLogin({ subject, email, ssoTenantId, superadminTenantId }) {
      let user = world.users.find((u) => u.sso_subject === subject)
      let byEmail = false
      if (!user && email) { user = world.users.find((u) => u.email === email); byEmail = Boolean(user) }
      if (!user) return { result: 'not_found' }
      const base = { user_id: user.id, tenant_id: user.tenant_id, full_name: user.full_name, email: user.email, role_code: user.role_code }
      if (byEmail && user.sso_subject && user.sso_subject !== subject) return { ...base, result: 'subject_conflict' }
      if (!tenantMatches(user, ssoTenantId, superadminTenantId)) return { ...base, result: 'tenant_mismatch' }
      if (!isActive(user)) return { ...base, result: 'inactive' }
      if (byEmail) user.sso_subject = subject
      return { ...base, result: 'ok' }
    },
    async saveRequest(r) { world.requests.set(r.idHash, { state: r.state, nonce: r.nonce, code_verifier: r.codeVerifier, return_to: r.returnTo }) },
    async takeRequest(idHash) { const r = world.requests.get(idHash) || null; world.requests.delete(idHash); return r },
    async audit(entry) { world.audits.push(entry) },
  }

  world.sessionStore = {
    async create(row) {
      if (row.replaceHash) world.sessions.delete(row.replaceHash)
      world.sessions.set(row.idHash, { ...row, baseRoleCode: null, baseTenantId: null })
    },
    async get(idHash) {
      const s = world.sessions.get(idHash)
      if (!s) return null
      const u = world.users.find((x) => x.id === s.userId)
      if (!u || !isActive(u) || u.role_code !== (s.baseRoleCode || s.roleCode)) return null
      return {
        user_id: s.userId, tenant_id: s.tenantId, role_code: s.roleCode, base_role_code: s.baseRoleCode, base_tenant_id: s.baseTenantId,
        auth_method: s.authMethod, full_name: u.full_name, email: u.email, must_change_password: 0,
      }
    },
    async setRole(idHash, v) { Object.assign(world.sessions.get(idHash) || {}, v) },
    async remove(idHash) { const s = world.sessions.get(idHash); world.sessions.delete(idHash); return s ? { auth_method: s.authMethod, id_token: s.idToken } : null },
  }

  world.accessLookup = async ({ email, ssoTenantId, superadminTenantId }) => {
    const u = world.users.find((x) => x.email === email && tenantMatches(x, ssoTenantId, superadminTenantId))
    return { user_exists: u ? 1 : 0, user_active: u && isActive(u) ? 1 : 0, role_code: u ? u.role_code : null }
  }

  return world
}
