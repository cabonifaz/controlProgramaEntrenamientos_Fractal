// SSO falso para las pruebas: discovery, JWKS, token endpoint y logout, con
// llaves RSA reales (jose). Las pruebas deciden que id_token devuelve cada
// code, para probar firmas, audiencias y vencimientos invalidos.

import crypto from 'node:crypto'
import express from 'express'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

export async function startFakeIdp({ clientId, clientSecret }) {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const other = await generateKeyPair('RS256') // llave que el SSO NO publica
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }
  const codes = new Map()
  const app = express()
  app.use(express.urlencoded({ extended: false }))
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  const issuer = `http://127.0.0.1:${server.address().port}/realms/baul`

  app.get('/realms/baul/.well-known/openid-configuration', (_req, res) => res.json({
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    jwks_uri: `${issuer}/jwks`,
    end_session_endpoint: `${issuer}/logout`,
    response_types_supported: ['code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['client_secret_basic'],
  }))
  app.get('/realms/baul/jwks', (_req, res) => res.json({ keys: [jwk] }))

  // Canje del code: exige client_secret_basic y PKCE S256 correctos.
  app.post('/realms/baul/token', (req, res) => {
    // RFC 6749 2.3.1: id y secreto van form-urlencoded dentro de Basic.
    const basic = /^Basic (.+)$/.exec(req.get('authorization') || '')
    const [id, secret] = basic ? Buffer.from(basic[1], 'base64').toString().split(':').map((p) => decodeURIComponent(p.replace(/\+/g, ' '))) : []
    if (id !== clientId || secret !== clientSecret) return res.status(401).json({ error: 'invalid_client' })
    const entry = codes.get(req.body.code)
    codes.delete(req.body.code)
    if (!entry) return res.status(400).json({ error: 'invalid_grant' })
    const challenge = crypto.createHash('sha256').update(req.body.code_verifier || '').digest('base64url')
    if (challenge !== entry.codeChallenge) return res.status(400).json({ error: 'invalid_grant', error_description: 'pkce' })
    res.json({ access_token: 'at-' + crypto.randomUUID(), token_type: 'Bearer', expires_in: 300, id_token: entry.idToken })
  })

  async function sign(claims, { key = 'good', alg = 'RS256', expiresIn = '5m', iss = issuer, aud = clientId } = {}) {
    if (alg === 'HS256') {
      return new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime(expiresIn)
        .sign(new TextEncoder().encode(clientSecret))
    }
    const signingKey = key === 'good' ? privateKey : other.privateKey
    let jwt = new SignJWT(claims).setProtectedHeader({ alg, kid: 'k1' }).setIssuedAt()
    if (iss) jwt = jwt.setIssuer(iss)
    if (aud) jwt = jwt.setAudience(aud)
    if (expiresIn) jwt = jwt.setExpirationTime(expiresIn)
    return jwt.sign(signingKey)
  }

  async function issueCode({ authorizeUrl, claims, tokenOptions = {}, nonceOverride }) {
    const u = new URL(authorizeUrl)
    const code = crypto.randomBytes(16).toString('hex')
    const nonce = nonceOverride ?? u.searchParams.get('nonce')
    const idToken = await sign({ ...claims, nonce }, tokenOptions)
    codes.set(code, { codeChallenge: u.searchParams.get('code_challenge'), idToken })
    return { code, state: u.searchParams.get('state') }
  }

  // Para pruebas en navegador: /authorize "inicia sesion" solo con las claims
  // fijadas en setAutoLogin y vuelve a la app con el code. /logout vuelve al
  // post_logout_redirect_uri.
  let autoClaims = null
  app.get('/realms/baul/authorize', async (req, res) => {
    if (!autoClaims) return res.status(400).send('sin usuario de prueba')
    const { code, state } = await issueCode({ authorizeUrl: `${issuer}${req.url.replace('/realms/baul', '')}`, claims: autoClaims })
    const back = new URL(req.query.redirect_uri)
    back.searchParams.set('code', code)
    back.searchParams.set('state', state)
    res.redirect(302, back.href)
  })
  app.get('/realms/baul/logout', (req, res) => res.redirect(302, req.query.post_logout_redirect_uri || '/'))

  return {
    issuer,
    sign,
    // Registra el code que el "usuario" trae de vuelta del SSO.
    issueCode,
    setAutoLogin(claims) { autoClaims = claims },
    close: () => new Promise((r) => server.close(r)),
  }
}
