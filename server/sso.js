// Ingreso por SSO del Baul (OpenID Connect, Authorization Code + PKCE).
//
// Toda la parte criptografica y de protocolo la hace openid-client (panva):
// discovery, PKCE S256, state, nonce, canje del code y validacion del
// id_token (firma por JWKS, iss, aud, exp, nonce). Aqui no se valida ningun
// JWT a mano.
//
// Reglas (ver CLAUDE.md "Integracion SSO con el Baul"):
// - El rol SIEMPRE es el que el usuario tiene en esta app; nunca viene del token.
// - No se crean usuarios automaticamente.
// - Tokens nunca en URL, logs ni localStorage.

import * as client from 'openid-client'
import { callProcedure } from './db.js'
import { readSsoConfig } from './ssoConfig.js'
import { sessions as defaultSessions, readCookie, randomHandle, hashHandle, cookieOptions } from './session.js'
import { securityEvent } from './securityLog.js'
import { noAccessPage, loginFailedPage, ssoUnavailablePage } from './ssoPages.js'

const SECURE = process.env.SESSION_COOKIE_SECURE !== 'false'
const TX_COOKIE = SECURE ? '__Host-fractal_sso_tx' : 'fractal_sso_tx'
const TX_MINUTES = 10
const DISCOVERY_RETRY_MS = 60 * 1000
export const ADMIN_ROLES = new Set(['super_admin', 'tenant_admin'])

// Solo rutas internas: empieza con una sola "/", sin "\" ni caracteres de
// control, y nunca de vuelta a /auth/ (evita bucles y redirecciones abiertas).
export function safeReturnTo(value) {
  if (typeof value !== 'string' || value.length > 512) return '/'
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\') || [...value].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return '/'
  try {
    const u = new URL(value, 'http://internal.invalid')
    if (u.origin !== 'http://internal.invalid' || u.pathname.startsWith('/auth/')) return '/'
    return u.pathname + u.search + u.hash
  } catch {
    return '/'
  }
}

export const dbSsoStore = {
  async resolveLogin({ subject, email, ssoTenantId, superadminTenantId }) {
    const [row] = await callProcedure('sp_sso_resolve_login', {
      p_subject: subject, p_email: email, p_sso_tenant_id: ssoTenantId, p_superadmin_sso_tenant: superadminTenantId,
    })
    return row
  },
  async saveRequest({ idHash, state, nonce, codeVerifier, returnTo, ttlMinutes }) {
    await callProcedure('sp_sso_request_create', {
      p_id_hash: idHash, p_state: state, p_nonce: nonce, p_code_verifier: codeVerifier, p_return_to: returnTo, p_ttl_minutes: ttlMinutes,
    })
  },
  async takeRequest(idHash) {
    const [row] = await callProcedure('sp_sso_request_take', { p_id_hash: idHash })
    return row || null
  },
  async audit({ userId = null, tenantId = null, email, roleCode = null, success, reason = null, ip, userAgent }) {
    await callProcedure('sp_auth_log_access', {
      p_user_id: userId, p_tenant_id: tenantId, p_email: (email || '').slice(0, 190), p_role_code: roleCode,
      p_success: success, p_failure_reason: reason, p_ip: ip, p_user_agent: userAgent ? String(userAgent).slice(0, 255) : null,
    })
  },
}

export function createSso({ config = readSsoConfig(), store = dbSsoStore, sessions = defaultSessions, discover = client.discovery } = {}) {
  let configPromise = null
  let activeConfig = null
  let retryTimer = null

  function discoverNow() {
    if (!config.configured) return Promise.resolve(null)
    if (activeConfig) return Promise.resolve(activeConfig)
    if (!configPromise) {
      const auth = config.tokenAuthMethod === 'client_secret_post'
        ? client.ClientSecretPost(config.clientSecret)
        : client.ClientSecretBasic(config.clientSecret)
      configPromise = discover(new URL(config.issuerUrl), config.clientId, { client_secret: config.clientSecret }, auth,
        config.allowInsecure ? { execute: [client.allowInsecureRequests] } : undefined)
        .then((cfg) => {
          // Exige firma valida del id_token contra el JWKS del SSO, aunque llegue por TLS.
          client.enableNonRepudiationChecks(cfg)
          activeConfig = cfg
          return cfg
        })
        .catch((err) => {
          configPromise = null
          securityEvent('sso_discovery_failed', { code: err?.code || err?.name || 'error' })
          throw err
        })
    }
    return configPromise
  }

  const sso = {
    config,
    // Activo = configurado y el discovery del Baul respondio bien al menos una vez.
    get active() { return Boolean(activeConfig) },
    get serverMetadata() { return activeConfig ? activeConfig.serverMetadata() : null },
    // Politica del login con contrasena: 'all' (sin SSO activo), 'admins' (respaldo) u 'off'.
    get legacyPolicy() {
      if (!activeConfig) return 'all'
      return config.legacyLoginEnabled ? 'admins' : 'off'
    },
    discover: discoverNow,
    // Reintenta el discovery cada minuto hasta lograrlo (arranque del servidor).
    start() {
      if (!config.configured) return
      const attempt = () => discoverNow().then(() => { clearTimeout(retryTimer); retryTimer = null }).catch(() => {
        retryTimer = setTimeout(attempt, DISCOVERY_RETRY_MS)
        retryTimer.unref?.()
      })
      attempt()
    },
    stop() { clearTimeout(retryTimer) },
    loginUrl(returnTo) {
      const target = safeReturnTo(returnTo)
      return target === '/' ? '/auth/sso/login' : `/auth/sso/login?returnTo=${encodeURIComponent(target)}`
    },
  }

  const meta = (req) => ({ ip: req.ip, userAgent: req.headers['user-agent'] || null })

  function deny(req, res, reason, details = {}) {
    securityEvent('sso_access_denied', { reason, ip: req.ip, ...details })
    res.status(403).set('Cache-Control', 'no-store').type('html').send(noAccessPage(config.issuerUrl))
  }

  function failed(req, res, reason, status = 400, code) {
    securityEvent('sso_token_invalid', { reason, code, ip: req.ip })
    res.status(status).set('Cache-Control', 'no-store').type('html').send(loginFailedPage(config.issuerUrl))
  }

  sso.register = function register(app) {
    app.get('/auth/sso/login', async (req, res) => {
      if (!config.configured) return res.redirect(302, '/')
      let cfg
      try { cfg = await discoverNow() } catch {
        return res.status(503).set('Cache-Control', 'no-store').type('html').send(ssoUnavailablePage())
      }
      try {
        const codeVerifier = client.randomPKCECodeVerifier()
        const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier)
        const state = client.randomState()
        const nonce = client.randomNonce()
        const handle = randomHandle()
        await store.saveRequest({ idHash: hashHandle(handle), state, nonce, codeVerifier, returnTo: safeReturnTo(req.query.returnTo), ttlMinutes: TX_MINUTES })
        res.cookie(TX_COOKIE, handle, cookieOptions(TX_MINUTES * 60 * 1000))
        const url = client.buildAuthorizationUrl(cfg, {
          redirect_uri: config.redirectUri, scope: config.scope, response_type: 'code',
          code_challenge: codeChallenge, code_challenge_method: 'S256', state, nonce,
        })
        res.set('Cache-Control', 'no-store').redirect(302, url.href)
      } catch (err) {
        securityEvent('sso_login_error', { code: err?.code || err?.name || 'error', ip: req.ip })
        res.status(500).set('Cache-Control', 'no-store').type('html').send(ssoUnavailablePage())
      }
    })

    app.get('/auth/sso/callback', async (req, res) => {
      if (!config.configured) return res.redirect(302, '/')
      const handle = readCookie(req, TX_COOKIE)
      res.clearCookie(TX_COOKIE, cookieOptions())
      if (!handle) return failed(req, res, 'missing_transaction')
      let tx
      let cfg
      try {
        tx = await store.takeRequest(hashHandle(handle))
        cfg = await discoverNow()
      } catch {
        return res.status(503).set('Cache-Control', 'no-store').type('html').send(ssoUnavailablePage())
      }
      if (!tx) return failed(req, res, 'unknown_or_expired_transaction')
      if (typeof req.query.error === 'string') return failed(req, res, 'provider_error', 400, req.query.error.slice(0, 60))

      let tokens
      try {
        const currentUrl = new URL(config.redirectUri)
        currentUrl.search = new URL(req.originalUrl, 'http://internal.invalid').search
        tokens = await client.authorizationCodeGrant(cfg, currentUrl, {
          pkceCodeVerifier: tx.code_verifier, expectedState: tx.state, expectedNonce: tx.nonce, idTokenExpected: true,
        })
      } catch (err) {
        return failed(req, res, 'token_validation_failed', 401, err?.code || err?.name || 'error')
      }

      const claims = tokens.claims() || {}
      const subject = typeof claims.sub === 'string' ? claims.sub : null
      const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : null
      const ssoTenantId = claims.tenant_id != null && claims.tenant_id !== '' ? String(claims.tenant_id) : null
      const auditBase = { email, ...meta(req) }
      try {
        if (!subject) return failed(req, res, 'missing_sub', 401)
        if (!ssoTenantId) {
          await store.audit({ ...auditBase, success: false, reason: 'sso_missing_tenant' })
          return deny(req, res, 'missing_tenant_claim')
        }
        if (claims.email_verified === false) {
          await store.audit({ ...auditBase, success: false, reason: 'sso_email_unverified' })
          return deny(req, res, 'email_unverified')
        }
        const found = await store.resolveLogin({ subject, email, ssoTenantId, superadminTenantId: config.superadminTenantId })
        if (!found || found.result !== 'ok') {
          const reason = found?.result || 'not_found'
          await store.audit({ ...auditBase, userId: found?.user_id ?? null, tenantId: found?.tenant_id ?? null, roleCode: found?.role_code ?? null, success: false, reason: `sso_${reason}` })
          return deny(req, res, reason, { userId: found?.user_id ?? undefined })
        }
        await sessions.start(req, res, {
          userId: Number(found.user_id), tenantId: found.tenant_id != null ? Number(found.tenant_id) : null,
          roleCode: found.role_code, authMethod: 'sso', idToken: tokens.id_token || null,
        })
        await store.audit({ ...auditBase, userId: found.user_id, tenantId: found.tenant_id, roleCode: found.role_code, success: true, reason: null })
        securityEvent('login_success', { method: 'sso', userId: Number(found.user_id), tenantId: found.tenant_id ?? undefined, role: found.role_code, ip: req.ip })
        res.set('Cache-Control', 'no-store').redirect(302, safeReturnTo(tx.return_to))
      } catch (err) {
        securityEvent('sso_login_error', { code: err?.code || err?.name || 'error', ip: req.ip })
        res.status(500).set('Cache-Control', 'no-store').type('html').send(ssoUnavailablePage())
      }
    })

    // Cierre de sesion unico: borra la sesion local y, si fue por SSO, cierra
    // tambien en el Baul (end_session_endpoint con id_token_hint).
    const logout = async (req, res) => {
      let ended = null
      try { ended = await sessions.end(req, res) } catch { /* la cookie igual se borro */ }
      res.set('Cache-Control', 'no-store')
      if (ended?.auth_method !== 'sso' || !config.configured) return res.redirect(303, '/')
      securityEvent('logout', { method: 'sso', ip: req.ip })
      try {
        const cfg = await discoverNow()
        if (!cfg.serverMetadata().end_session_endpoint) return res.redirect(303, config.postLogoutUri)
        const url = client.buildEndSessionUrl(cfg, {
          post_logout_redirect_uri: config.postLogoutUri,
          ...(ended.id_token ? { id_token_hint: ended.id_token } : {}),
        })
        res.redirect(303, url.href)
      } catch {
        res.redirect(303, config.postLogoutUri)
      }
    }
    app.get('/auth/sso/logout', logout)
    app.post('/auth/sso/logout', logout)

    // La pantalla pregunta como debe ingresar el usuario (publico, sin datos sensibles).
    app.get('/api/auth/config', (_req, res) => {
      res.set('Cache-Control', 'no-store').json({ data: { sso: sso.active, legacy: sso.legacyPolicy } })
    })
  }

  return sso
}
