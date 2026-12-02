// La sesion vive en el servidor y viaja en una cookie HttpOnly: el
// navegador NO guarda tokens (ni en localStorage ni en sessionStorage).
// Al cargar la pagina se pregunta al servidor quien es el usuario.
//
// session.token ya no es un secreto: es una clave "usuario:rol" que solo
// sirve para que las pantallas se recarguen al cambiar de sesion o de rol
// (los componentes la siguen recibiendo como antes y apiRequest la ignora).

const SECTION_KEY = 'fractal-active-section'

function safe(fn, fallback = null) {
  try {
    return fn()
  } catch {
    return fallback
  }
}

export const roleKeyByCode = { student: 'student', instructor: 'instructor', tenant_admin: 'admin', super_admin: 'superAdmin' }

// Sesion de la pantalla a partir de la respuesta del servidor ({ user, baseProfile }).
export function buildSession(user, baseProfile = null) {
  const role = roleKeyByCode[user?.roleCode]
  if (!role) return null
  const session = { role, token: `${user.id}:${user.roleCode}`, profile: user }
  if (baseProfile) {
    session.baseRole = roleKeyByCode[baseProfile.roleCode]
    session.baseProfile = baseProfile
  }
  return session
}

// Sesion vigente segun el servidor (o null si no hay).
export async function fetchSession() {
  const response = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
  if (response.status === 401) return null
  if (!response.ok) throw new Error('session_unavailable')
  const body = await response.json()
  return buildSession(body.user, body.baseProfile)
}

// Como se ingresa: { sso: bool, legacy: 'all' | 'admins' | 'off' }.
export async function fetchAuthConfig() {
  try {
    const response = await fetch('/api/auth/config', { credentials: 'same-origin', cache: 'no-store' })
    if (!response.ok) throw new Error()
    return (await response.json()).data
  } catch {
    return { sso: false, legacy: 'all' }
  }
}

// Ruta actual como destino tras ingresar (solo rutas internas).
export function currentReturnTo() {
  return window.location.pathname + window.location.search
}

export function goToSsoLogin(returnTo = currentReturnTo()) {
  const target = returnTo && returnTo !== '/' ? `?returnTo=${encodeURIComponent(returnTo)}` : ''
  window.location.assign(`/auth/sso/login${target}`)
}

// Cierre de sesion: el servidor borra la sesion y, si se entro por el Baul,
// cierra tambien alli. Es un POST de formulario para que el navegador siga
// la redireccion al Baul.
export function logoutEverywhere() {
  clearSession()
  const form = document.createElement('form')
  form.method = 'POST'
  form.action = '/auth/sso/logout'
  document.body.appendChild(form)
  form.submit()
}

export function clearSession() {
  safe(() => sessionStorage.removeItem(SECTION_KEY))
  // Restos de versiones anteriores, que guardaban el token en el navegador.
  safe(() => { localStorage.removeItem('fractal-session'); sessionStorage.removeItem('fractal-session') })
}

// Seccion del menu activa, para volver a ella al recargar.
export function loadActiveSection() {
  return safe(() => sessionStorage.getItem(SECTION_KEY))
}

export function saveActiveSection(section) {
  safe(() => sessionStorage.setItem(SECTION_KEY, section))
}

// apiRequest/apiUpload avisan con este evento cuando el servidor dice que no
// hay sesion vigente; la app vuelve al ingreso.
export const SESSION_EXPIRED_EVENT = 'fractal:session-expired'
