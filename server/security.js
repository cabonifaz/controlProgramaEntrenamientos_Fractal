// Cabeceras de seguridad (helmet) y freno CSRF para la sesion por cookie.

import helmet from 'helmet'
import { securityEvent } from './securityLog.js'

const originOf = (url) => { try { return new URL(url).origin } catch { return null } }

// CSP de la app. Estilos 'unsafe-inline' porque React usa style="" en
// componentes; scripts solo propios (sin inline). El ingreso y cierre en el
// Baul son redirecciones: form-action permite su origen.
export function securityHeaders({ sso }) {
  const ssoOrigins = () => {
    const list = new Set()
    const issuer = originOf(sso?.config?.issuerUrl)
    if (issuer) list.add(issuer)
    const endSession = originOf(sso?.serverMetadata?.end_session_endpoint)
    if (endSession) list.add(endSession)
    const authorize = originOf(sso?.serverMetadata?.authorization_endpoint)
    if (authorize) list.add(authorize)
    return [...list].join(' ')
  }
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'", 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'],
        frameSrc: ["'self'", 'https://www.youtube-nocookie.com', 'https://www.youtube.com', 'https://player.vimeo.com'],
        mediaSrc: ["'self'", 'blob:', 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'", () => ssoOrigins()],
        frameAncestors: ["'none'"],
        ...(process.env.NODE_ENV === 'production' ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true },
    frameguard: { action: 'deny' },
    noSniff: true,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    // Las imagenes publicas (logos) se ven en correos y otras webs.
    crossOriginResourcePolicy: false,
    crossOriginEmbedderPolicy: false,
  })
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// La sesion va en cookie: un POST desde otro sitio no debe poder usarla.
// SameSite=Lax ya lo frena en navegadores modernos; ademas se rechaza todo
// metodo que cambia datos con Origin ajeno o Sec-Fetch-Site cross-site.
// La API externa usa tokens Bearer propios (no cookies) y queda fuera.
export function rejectCrossSiteWrites(req, res, next) {
  if (SAFE_METHODS.has(req.method) || req.path.startsWith('/api/external/')) return next()
  const origin = req.get('origin')
  const expected = `${req.protocol}://${req.get('host')}`
  const site = req.get('sec-fetch-site')
  const crossOrigin = origin ? origin !== expected : site === 'cross-site'
  if (crossOrigin) {
    securityEvent('csrf_blocked', { path: req.path, ip: req.ip })
    return res.status(403).json({ message: 'forbidden' })
  }
  next()
}
