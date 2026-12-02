// Pantallas que el servidor devuelve durante el ingreso por SSO. Sin
// JavaScript; textos genericos (el detalle del motivo queda solo en el log).

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

function page({ title, kicker, heading, body, actionHref, actionLabel, secondaryHref, secondaryLabel }) {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(title)}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px 16px;background:#f5f7f8;color:#17232d;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
  main{width:100%;max-width:460px;background:#fff;border:1px solid #dfe6e9;border-radius:14px;padding:32px 28px;box-shadow:0 10px 30px rgba(23,35,45,.08)}
  .kicker{margin:0 0 8px;font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#4f616b;font-weight:700}
  h1{margin:0 0 12px;font-size:22px;line-height:1.3;color:#06425e}
  p{margin:0 0 20px;font-size:15px;line-height:1.55;color:#3d4f59}
  .actions{display:grid;gap:10px}
  a.btn{display:flex;align-items:center;justify-content:center;min-height:46px;border-radius:8px;background:#06425e;color:#fff;font-weight:700;text-decoration:none;font-size:15px;padding:0 16px}
  a.btn:focus-visible,a.link:focus-visible{outline:3px solid #f4a500;outline-offset:2px}
  a.link{justify-self:center;color:#06425e;font-size:14px;font-weight:600}
</style>
</head>
<body>
<main>
  <p class="kicker">${escapeHtml(kicker)}</p>
  <h1>${escapeHtml(heading)}</h1>
  <p>${escapeHtml(body)}</p>
  <div class="actions">
    <a class="btn" href="${escapeHtml(actionHref)}">${escapeHtml(actionLabel)}</a>
    ${secondaryHref ? `<a class="link" href="${escapeHtml(secondaryHref)}">${escapeHtml(secondaryLabel)}</a>` : ''}
  </div>
</main>
</body>
</html>`
}

export function noAccessPage(baulUrl) {
  return page({
    title: 'Sin acceso',
    kicker: 'Fractal Training OS',
    heading: 'No tienes acceso a esta aplicación',
    body: 'Tu cuenta del Baúl no está habilitada para esta aplicación. Si crees que es un error, pide acceso al administrador de tu organización.',
    actionHref: baulUrl,
    actionLabel: 'Volver al Baúl',
  })
}

export function loginFailedPage(baulUrl) {
  return page({
    title: 'No pudimos completar el ingreso',
    kicker: 'Fractal Training OS',
    heading: 'No pudimos completar tu ingreso',
    body: 'El ingreso se interrumpió o venció. Vuelve a intentarlo; si el problema sigue, entra de nuevo desde el Baúl.',
    actionHref: '/auth/sso/login',
    actionLabel: 'Intentar de nuevo',
    secondaryHref: baulUrl,
    secondaryLabel: 'Volver al Baúl',
  })
}

export function ssoUnavailablePage() {
  return page({
    title: 'Ingreso no disponible',
    kicker: 'Fractal Training OS',
    heading: 'El ingreso por el Baúl no está disponible',
    body: 'No pudimos conectar con el Baúl en este momento. Inténtalo de nuevo en unos minutos.',
    actionHref: '/',
    actionLabel: 'Volver al inicio',
  })
}
