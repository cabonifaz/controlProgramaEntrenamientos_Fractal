// Configuracion del SSO del Baul. Todo sale de variables de entorno: nada de
// URLs, ids ni secretos escritos en el codigo.
//
// El SSO queda "configurado" cuando estan las cinco variables obligatorias.
// Queda "activo" (ver sso.js) recien cuando ademas el discovery del Baul
// respondio bien; mientras tanto el login antiguo sigue abierto para todos.

const REQUIRED = ['SSO_ISSUER_URL', 'SSO_CLIENT_ID', 'SSO_CLIENT_SECRET', 'SSO_REDIRECT_URI', 'SSO_POST_LOGOUT_URI']

const clean = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)

export const SESSION_HOURS = 8

export function readSsoConfig(env = process.env) {
  const values = Object.fromEntries(REQUIRED.map((k) => [k, clean(env[k])]))
  const configured = REQUIRED.every((k) => values[k])
  const issuerUrl = values.SSO_ISSUER_URL
  let issuerHost = null
  try { issuerHost = issuerUrl ? new URL(issuerUrl).hostname : null } catch { issuerHost = null }
  return {
    configured,
    missing: REQUIRED.filter((k) => !values[k]),
    issuerUrl,
    clientId: values.SSO_CLIENT_ID,
    clientSecret: values.SSO_CLIENT_SECRET,
    redirectUri: values.SSO_REDIRECT_URI,
    postLogoutUri: values.SSO_POST_LOGOUT_URI,
    serviceAudience: clean(env.SSO_SERVICE_AUDIENCE),
    // Super admin no tiene tenant en esta app: entra por SSO solo si el
    // tenant_id del token es este. Sin definir, el super admin no entra por SSO.
    superadminTenantId: clean(env.SSO_SUPERADMIN_TENANT_ID),
    // client_secret_basic es el metodo por defecto de OIDC; algunos SSO piden post.
    tokenAuthMethod: clean(env.SSO_TOKEN_AUTH_METHOD) === 'client_secret_post' ? 'client_secret_post' : 'client_secret_basic',
    scope: clean(env.SSO_SCOPE) || 'openid email profile',
    // Respaldo de emergencia: solo administradores, solo si el SSO esta activo.
    legacyLoginEnabled: clean(env.LEGACY_LOGIN_ENABLED)?.toLowerCase() === 'true',
    // HTTP sin TLS solo para un SSO local de pruebas (localhost / 127.0.0.1).
    allowInsecure: ['localhost', '127.0.0.1'].includes(issuerHost),
    sessionMinutes: SESSION_HOURS * 60,
  }
}
