// GET /api/sso/access?email=...&tenant_id=...  (lo llama el Baul, servidor a servidor)
//
// Exige Authorization: Bearer <token de servicio>, validado con jose (panva)
// contra el JWKS del SSO: firma, iss = issuer del SSO, aud = SSO_SERVICE_AUDIENCE,
// exp obligatorio. Responde {"exists", "active", "role"}; un usuario inexistente
// responde lo mismo que uno de otro tenant y con un tiempo parecido.

import { createRemoteJWKSet, jwtVerify } from 'jose'
import rateLimit from 'express-rate-limit'
import { callProcedure } from './db.js'
import { securityEvent } from './securityLog.js'

// Solo firmas asimetricas: un token HS256/"none" nunca se acepta.
const ALGORITHMS = ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512', 'EdDSA']
const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9.-]{1,180}\.[A-Za-z]{2,24}$/
const TENANT = /^[A-Za-z0-9._:-]{1,100}$/
const MIN_RESPONSE_MS = 150

export async function dbAccessLookup({ email, ssoTenantId, superadminTenantId }) {
  const [row] = await callProcedure('sp_sso_access_lookup', { p_email: email, p_sso_tenant_id: ssoTenantId, p_superadmin_sso_tenant: superadminTenantId })
  return row
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function registerSsoAccessRoute(app, { sso, lookup = dbAccessLookup, limit = 60 } = {}) {
  let jwks = null
  let jwksUri = null
  const getJwks = (uri) => {
    if (!jwks || jwksUri !== uri) { jwks = createRemoteJWKSet(new URL(uri)); jwksUri = uri }
    return jwks
  }

  const limiter = rateLimit({
    windowMs: 60 * 1000, limit, standardHeaders: 'draft-7', legacyHeaders: false,
    handler: (req, res) => {
      securityEvent('sso_access_rate_limited', { ip: req.ip })
      res.status(429).json({ message: 'too_many_requests' })
    },
  })

  app.get('/api/sso/access', limiter, async (req, res) => {
    const started = Date.now()
    res.set('Cache-Control', 'no-store')
    const metadata = sso.serverMetadata
    if (!sso.active || !metadata?.jwks_uri || !sso.config.serviceAudience) {
      return res.status(503).json({ message: 'sso_not_configured' })
    }

    const header = req.get('authorization') || ''
    const match = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(header)
    if (!match) {
      securityEvent('sso_service_token_invalid', { reason: 'missing_token', ip: req.ip })
      return res.status(401).set('WWW-Authenticate', 'Bearer').json({ message: 'invalid_token' })
    }
    try {
      await jwtVerify(match[1], getJwks(metadata.jwks_uri), {
        issuer: metadata.issuer, audience: sso.config.serviceAudience, algorithms: ALGORITHMS, requiredClaims: ['exp'],
      })
    } catch (err) {
      securityEvent('sso_service_token_invalid', { reason: 'verification_failed', code: err?.code || err?.name || 'error', ip: req.ip })
      return res.status(401).set('WWW-Authenticate', 'Bearer error="invalid_token"').json({ message: 'invalid_token' })
    }

    // Validacion estricta: exactamente email y tenant_id, una vez cada uno.
    const keys = Object.keys(req.query)
    const { email, tenant_id: tenantId } = req.query
    if (keys.length !== 2 || typeof email !== 'string' || typeof tenantId !== 'string' || email.length > 190 || !EMAIL.test(email) || !TENANT.test(tenantId)) {
      return res.status(400).json({ message: 'invalid_parameters' })
    }

    try {
      const row = await lookup({ email: email.trim().toLowerCase(), ssoTenantId: tenantId, superadminTenantId: sso.config.superadminTenantId })
      const exists = Boolean(Number(row?.user_exists))
      const body = { exists, active: exists && Boolean(Number(row?.user_active)), role: exists ? (row?.role_code || null) : null }
      const wait = MIN_RESPONSE_MS - (Date.now() - started)
      if (wait > 0) await sleep(wait)
      res.json(body)
    } catch {
      res.status(500).json({ message: 'Unexpected server error' })
    }
  })
}
