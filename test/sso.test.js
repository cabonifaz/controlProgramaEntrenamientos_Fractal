// Pruebas del ingreso por SSO del Baul y del endpoint de acceso.
// Corre sin base de datos: SSO falso local (test/helpers/fakeIdp.js) y
// almacenes en memoria con las mismas reglas que los procedimientos.
//   npm test

import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createSso, safeReturnTo } from '../server/sso.js'
import { registerSsoAccessRoute } from '../server/ssoAccess.js'
import { createSessionManager, sessionProfile } from '../server/session.js'
import { makeAuthenticate } from '../server/middleware/authenticate.js'
import { securityHeaders, rejectCrossSiteWrites } from '../server/security.js'
import { startFakeIdp } from './helpers/fakeIdp.js'
import { createMemoryWorld } from './helpers/memoryStores.js'

const CLIENT_ID = 'fractal-app'
const CLIENT_SECRET = 'test-secret-no-real'
const SERVICE_AUD = 'fractal-access'
const past = () => Math.floor(Date.now() / 1000) - 600

let idp
let server
let base
let world
let sso
let config

function freshWorld() {
  return createMemoryWorld({
    tenants: [
      { id: 1, sso_tenant_id: 'baul-acme', active: true },
      { id: 2, sso_tenant_id: 'baul-otra', active: true },
      { id: 3, sso_tenant_id: null, active: true },
    ],
    users: [
      { id: 10, tenant_id: 1, email: 'ana@acme.test', full_name: 'Ana Admin', role_code: 'tenant_admin', is_active: true, sso_subject: null },
      { id: 11, tenant_id: 1, email: 'ivan@acme.test', full_name: 'Ivan Instructor', role_code: 'instructor', is_active: true, sso_subject: null },
      { id: 12, tenant_id: 1, email: 'baja@acme.test', full_name: 'Usuario Inactivo', role_code: 'student', is_active: false, sso_subject: null },
      { id: 13, tenant_id: null, email: 'root@fractal.test', full_name: 'Super Admin', role_code: 'super_admin', is_active: true, sso_subject: null },
      { id: 14, tenant_id: 3, email: 'sin@vincular.test', full_name: 'Tenant sin vincular', role_code: 'student', is_active: true, sso_subject: null },
    ],
  })
}

const cookiesFrom = (res) => (res.headers.getSetCookie?.() || [])
const cookiePair = (res, prefix) => {
  const raw = cookiesFrom(res).find((c) => c.startsWith(prefix) && !/^[^=]+=;/.test(c))
  return raw ? raw.split(';')[0] : null
}
const SID = '__Host-fractal_sid'
const TX = '__Host-fractal_sso_tx'

// Recorre el flujo completo: /auth/sso/login -> SSO -> /auth/sso/callback
async function ssoLogin(claims, { tokenOptions, returnTo = '/programas', cookie, nonceOverride, stateOverride } = {}) {
  const start = await fetch(`${base}/auth/sso/login?returnTo=${encodeURIComponent(returnTo)}`, { redirect: 'manual', headers: cookie ? { cookie } : {} })
  assert.equal(start.status, 302)
  const authorizeUrl = start.headers.get('location')
  const tx = cookiePair(start, TX)
  const { code, state } = await idp.issueCode({ authorizeUrl, claims, tokenOptions, nonceOverride })
  const cb = await fetch(`${base}/auth/sso/callback?code=${code}&state=${stateOverride || state}`, {
    redirect: 'manual', headers: { cookie: [tx, cookie].filter(Boolean).join('; ') },
  })
  return { start, authorizeUrl, callback: cb, tx, code, state, session: cookiePair(cb, SID) }
}

const me = (sessionCookie) => fetch(`${base}/api/auth/me`, { headers: sessionCookie ? { cookie: sessionCookie } : {} })

before(async () => {
  idp = await startFakeIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET })
  world = freshWorld()
  config = {
    configured: true, issuerUrl: idp.issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET,
    redirectUri: 'pendiente', postLogoutUri: 'https://baul.example/salir', serviceAudience: SERVICE_AUD,
    superadminTenantId: 'baul-root', tokenAuthMethod: 'client_secret_basic', scope: 'openid email profile',
    legacyLoginEnabled: false, allowInsecure: true, sessionMinutes: 480,
  }
  // Los almacenes delegan en el "mundo" actual, que se renueva en cada prueba.
  const ssoStore = new Proxy({}, { get: (_t, k) => (...a) => world.ssoStore[k](...a) })
  const sessionStore = new Proxy({}, { get: (_t, k) => (...a) => world.sessionStore[k](...a) })
  const sessions = createSessionManager({ store: sessionStore, ttlMinutes: 480 })
  sso = createSso({ config, store: ssoStore, sessions })

  const app = express()
  app.set('trust proxy', 1)
  app.use(securityHeaders({ sso }))
  app.use(rejectCrossSiteWrites)
  app.use(express.json())
  sso.register(app)
  registerSsoAccessRoute(app, { sso, lookup: (...a) => world.accessLookup(...a), limit: 1000 })
  app.get('/api/auth/me', makeAuthenticate(sessions), (req, res) => res.json(sessionProfile(req.sessionRow)))
  app.post('/api/echo', (_req, res) => res.json({ ok: true }))
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  base = `http://127.0.0.1:${server.address().port}`
  config.redirectUri = `${base}/auth/sso/callback`
  await sso.discover()
})

after(async () => {
  sso?.stop()
  await new Promise((r) => server.close(r))
  await idp.close()
})

beforeEach(() => { world = freshWorld() })

describe('Login OIDC', () => {
  test('el login redirige al SSO con state, nonce y PKCE S256', async () => {
    const res = await fetch(`${base}/auth/sso/login`, { redirect: 'manual' })
    assert.equal(res.status, 302)
    const u = new URL(res.headers.get('location'))
    assert.equal(u.origin + u.pathname, `${idp.issuer}/authorize`)
    assert.equal(u.searchParams.get('code_challenge_method'), 'S256')
    assert.ok(u.searchParams.get('code_challenge'))
    assert.ok(u.searchParams.get('state'))
    assert.ok(u.searchParams.get('nonce'))
    assert.equal(u.searchParams.get('client_id'), CLIENT_ID)
    const tx = cookiesFrom(res).find((c) => c.startsWith(TX))
    assert.match(tx, /HttpOnly/i)
    assert.match(tx, /SameSite=Lax/i)
  })

  test('usuario existente entra con SU rol (el rol del token se ignora)', async () => {
    const { callback, session } = await ssoLogin({ sub: 'sub-ana', email: 'ana@acme.test', tenant_id: 'baul-acme', role: 'super_admin', roles: ['super_admin'] })
    assert.equal(callback.status, 302)
    assert.equal(callback.headers.get('location'), '/programas')
    const raw = cookiesFrom(callback).find((c) => c.startsWith(SID))
    assert.match(raw, /HttpOnly/i)
    assert.match(raw, /Secure/i)
    assert.match(raw, /SameSite=Lax/i)
    assert.ok(!callback.headers.get('location').includes('token'), 'sin tokens en la URL')
    const body = await (await me(session)).json()
    assert.equal(body.user.roleCode, 'tenant_admin')
    assert.equal(body.user.id, 10)
    // Se vinculo el sub para los siguientes ingresos
    assert.equal(world.users.find((u) => u.id === 10).sso_subject, 'sub-ana')
    assert.equal(world.audits.at(-1).success, true)
  })

  test('el siguiente ingreso encuentra al usuario por sso_subject aunque cambie el correo', async () => {
    world.users.find((u) => u.id === 11).sso_subject = 'sub-ivan'
    const { callback, session } = await ssoLogin({ sub: 'sub-ivan', email: 'ivan.nuevo@acme.test', tenant_id: 'baul-acme' })
    assert.equal(callback.status, 302)
    assert.equal((await (await me(session)).json()).user.roleCode, 'instructor')
  })

  test('el ID de sesion se regenera al loguear (la sesion anterior deja de valer)', async () => {
    const first = await ssoLogin({ sub: 'sub-ana', email: 'ana@acme.test', tenant_id: 'baul-acme' })
    const second = await ssoLogin({ sub: 'sub-ana', email: 'ana@acme.test', tenant_id: 'baul-acme' }, { cookie: first.session })
    assert.notEqual(first.session, second.session)
    assert.equal((await me(first.session)).status, 401)
    assert.equal((await me(second.session)).status, 200)
  })

  test('usuario inexistente recibe 403 "No tienes acceso" y NO se crea', async () => {
    const before = world.users.length
    const { callback, session } = await ssoLogin({ sub: 'sub-x', email: 'nadie@acme.test', tenant_id: 'baul-acme' })
    assert.equal(callback.status, 403)
    const html = await callback.text()
    assert.match(html, /No tienes acceso a esta aplicación/)
    assert.match(html, /Volver al Baúl/)
    assert.ok(html.includes(`href="${idp.issuer}"`))
    assert.equal(session, null)
    assert.equal(world.users.length, before)
  })

  test('usuario de otro tenant recibe 403', async () => {
    const { callback, session } = await ssoLogin({ sub: 'sub-ana', email: 'ana@acme.test', tenant_id: 'baul-otra' })
    assert.equal(callback.status, 403)
    assert.equal(session, null)
    assert.equal(world.users.find((u) => u.id === 10).sso_subject, null, 'no se vincula si el tenant no coincide')
  })

  test('tenant sin ID del Baul configurado recibe 403', async () => {
    const { callback } = await ssoLogin({ sub: 'sub-s', email: 'sin@vincular.test', tenant_id: 'cualquiera' })
    assert.equal(callback.status, 403)
  })

  test('usuario inactivo recibe 403', async () => {
    const { callback } = await ssoLogin({ sub: 'sub-baja', email: 'baja@acme.test', tenant_id: 'baul-acme' })
    assert.equal(callback.status, 403)
  })

  test('token sin claim tenant_id recibe 403', async () => {
    const { callback } = await ssoLogin({ sub: 'sub-ana', email: 'ana@acme.test' })
    assert.equal(callback.status, 403)
  })

  test('super admin entra solo con el tenant definido en SSO_SUPERADMIN_TENANT_ID', async () => {
    const ok = await ssoLogin({ sub: 'sub-root', email: 'root@fractal.test', tenant_id: 'baul-root' })
    assert.equal(ok.callback.status, 302)
    assert.equal((await (await me(ok.session)).json()).user.roleCode, 'super_admin')
    world = freshWorld()
    const ko = await ssoLogin({ sub: 'sub-root', email: 'root@fractal.test', tenant_id: 'baul-acme' })
    assert.equal(ko.callback.status, 403)
  })

  test('el destino tras ingresar solo puede ser una ruta interna', async () => {
    const { callback } = await ssoLogin({ sub: 'sub-ana', email: 'ana@acme.test', tenant_id: 'baul-acme' }, { returnTo: '//evil.example/robar' })
    assert.equal(callback.headers.get('location'), '/')
  })
})

describe('id_token invalido es rechazado', () => {
  const claims = { sub: 'sub-ana', email: 'ana@acme.test', tenant_id: 'baul-acme' }
  const rejected = async (opts) => {
    const { callback, session } = await ssoLogin(claims, opts)
    assert.equal(callback.status, 401)
    assert.match(await callback.text(), /No pudimos completar tu ingreso/)
    assert.equal(session, null)
    assert.equal(world.sessions.size, 0)
  }
  test('firma con una llave que el SSO no publica', () => rejected({ tokenOptions: { key: 'other' } }))
  test('vencido', () => rejected({ tokenOptions: { expiresIn: past() } }))
  test('audiencia distinta', () => rejected({ tokenOptions: { aud: 'otra-app' } }))
  test('emisor distinto', () => rejected({ tokenOptions: { iss: 'https://otro-sso.example' } }))
  test('nonce distinto', () => rejected({ nonceOverride: 'nonce-falso' }))

  test('state distinto', async () => {
    const { callback, session } = await ssoLogin(claims, { stateOverride: 'state-falso' })
    assert.equal(callback.status, 401)
    assert.equal(session, null)
  })

  test('el callback sin la cookie de la transaccion se rechaza', async () => {
    const res = await fetch(`${base}/auth/sso/callback?code=abc&state=xyz`, { redirect: 'manual' })
    assert.equal(res.status, 400)
  })

  test('una transaccion no se puede reutilizar', async () => {
    const first = await ssoLogin(claims)
    assert.equal(first.callback.status, 302)
    const replay = await fetch(`${base}/auth/sso/callback?code=${first.code}&state=${first.state}`, { redirect: 'manual', headers: { cookie: first.tx } })
    assert.equal(replay.status, 400)
  })
})

describe('Sesion y cierre de sesion', () => {
  test('sin sesion, /api/auth/me responde 401 session_required', async () => {
    const res = await me()
    assert.equal(res.status, 401)
    assert.equal((await res.json()).message, 'session_required')
  })

  test('el logout borra la sesion local y redirige al end_session del SSO', async () => {
    const { session } = await ssoLogin({ sub: 'sub-ana', email: 'ana@acme.test', tenant_id: 'baul-acme' })
    const res = await fetch(`${base}/auth/sso/logout`, { method: 'POST', redirect: 'manual', headers: { cookie: session } })
    assert.equal(res.status, 303)
    const u = new URL(res.headers.get('location'))
    assert.equal(u.origin + u.pathname, `${idp.issuer}/logout`)
    assert.equal(u.searchParams.get('post_logout_redirect_uri'), 'https://baul.example/salir')
    assert.ok(u.searchParams.get('id_token_hint'))
    assert.equal((await me(session)).status, 401)
  })

  test('la sesion se invalida si el usuario se desactiva', async () => {
    const { session } = await ssoLogin({ sub: 'sub-ana', email: 'ana@acme.test', tenant_id: 'baul-acme' })
    world.users.find((u) => u.id === 10).is_active = false
    assert.equal((await me(session)).status, 401)
  })
})

describe('GET /api/sso/access', () => {
  const access = (query, token) => fetch(`${base}/api/sso/access?${query}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
  const serviceToken = (opts = {}) => idp.sign({ sub: 'baul-service' }, { aud: SERVICE_AUD, ...opts })

  test('sin token responde 401', async () => {
    const res = await access('email=ana@acme.test&tenant_id=baul-acme')
    assert.equal(res.status, 401)
  })

  test('con token valido responde exists/active/role del usuario', async () => {
    const res = await access('email=ana@acme.test&tenant_id=baul-acme', await serviceToken())
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { exists: true, active: true, role: 'tenant_admin' })
  })

  test('usuario inexistente u otro tenant: exists=false, sin rol, con tiempo similar', async () => {
    const token = await serviceToken()
    const t0 = Date.now()
    const a = await access('email=nadie@acme.test&tenant_id=baul-acme', token)
    const t1 = Date.now()
    const b = await access('email=ana@acme.test&tenant_id=baul-otra', token)
    const t2 = Date.now()
    const c = await access('email=ana@acme.test&tenant_id=baul-acme', token)
    const t3 = Date.now()
    assert.deepEqual(await a.json(), { exists: false, active: false, role: null })
    assert.deepEqual(await b.json(), { exists: false, active: false, role: null })
    assert.equal(c.status, 200)
    for (const ms of [t1 - t0, t2 - t1, t3 - t2]) assert.ok(ms >= 140, `respuesta demasiado rapida (${ms} ms)`)
  })

  test('usuario inactivo: exists=true, active=false', async () => {
    const res = await access('email=baja@acme.test&tenant_id=baul-acme', await serviceToken())
    assert.deepEqual(await res.json(), { exists: true, active: false, role: 'student' })
  })

  for (const [name, opts] of [
    ['vencido', { expiresIn: past() }],
    ['audiencia distinta', { aud: 'otra-api' }],
    ['emisor distinto', { iss: 'https://otro-sso.example' }],
    ['firma con llave desconocida', { key: 'other' }],
    ['HS256 (simetrico)', { alg: 'HS256' }],
  ]) {
    test(`token ${name} responde 401`, async () => {
      const res = await access('email=ana@acme.test&tenant_id=baul-acme', await serviceToken(opts))
      assert.equal(res.status, 401)
    })
  }

  test('token sin exp responde 401', async () => {
    const res = await access('email=ana@acme.test&tenant_id=baul-acme', await serviceToken({ expiresIn: null }))
    assert.equal(res.status, 401)
  })

  test('el id_token de la app no sirve como token de servicio (otra audiencia)', async () => {
    const res = await access('email=ana@acme.test&tenant_id=baul-acme', await idp.sign({ sub: 'x' }))
    assert.equal(res.status, 401)
  })

  test('parametros invalidos responden 400', async () => {
    const token = await serviceToken()
    for (const q of ['email=no-es-correo&tenant_id=baul-acme', 'email=ana@acme.test', 'email=ana@acme.test&tenant_id=a%20b',
      'email=ana@acme.test&tenant_id=baul-acme&extra=1', 'email=ana@acme.test&email=otro@acme.test&tenant_id=baul-acme']) {
      assert.equal((await access(q, token)).status, 400, q)
    }
  })
})

describe('Seguridad', () => {
  test('cabeceras CSP, HSTS, X-Frame-Options, nosniff y Referrer-Policy', async () => {
    const res = await me()
    assert.match(res.headers.get('content-security-policy'), /default-src 'self'/)
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/)
    assert.match(res.headers.get('strict-transport-security'), /max-age=31536000/)
    assert.equal(res.headers.get('x-frame-options'), 'DENY')
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
  })

  test('form-action permite el SSO (para el cierre de sesion)', async () => {
    const res = await me()
    assert.ok(res.headers.get('content-security-policy').includes(`form-action 'self' ${new URL(idp.issuer).origin}`))
  })

  test('un POST desde otro sitio se rechaza; desde el mismo origen pasa', async () => {
    const evil = await fetch(`${base}/api/echo`, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' })
    assert.equal(evil.status, 403)
    const same = await fetch(`${base}/api/echo`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: '{}' })
    assert.equal(same.status, 200)
  })

  test('safeReturnTo solo acepta rutas internas', () => {
    assert.equal(safeReturnTo('/programas?x=1'), '/programas?x=1')
    for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example', '/auth/sso/login', 'programas', '/a\nb', null, '/' + 'a'.repeat(600)]) {
      assert.equal(safeReturnTo(bad), '/', String(bad))
    }
  })

  test('politica del login antiguo: todos sin SSO, admins con respaldo, nadie sin respaldo', async () => {
    assert.equal(createSso({ config: { ...config, configured: false } }).legacyPolicy, 'all')
    assert.equal(sso.legacyPolicy, 'off')
    const withBackup = createSso({ config: { ...config, legacyLoginEnabled: true }, store: world.ssoStore })
    await withBackup.discover()
    assert.equal(withBackup.legacyPolicy, 'admins')
  })
})
