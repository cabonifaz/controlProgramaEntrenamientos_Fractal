// Eventos de seguridad (login correcto, 403 por acceso, token invalido...).
// Una linea JSON por evento para poder filtrarlos en los logs de Railway.
// Solo campos de una lista blanca: nunca tokens, codigos, cookies ni correos.

const ALLOWED = ['userId', 'tenantId', 'role', 'reason', 'method', 'ip', 'path', 'code']

export function securityEvent(event, details = {}) {
  const entry = { level: 'security', event, at: new Date().toISOString() }
  for (const key of ALLOWED) {
    const value = details[key]
    if (value === undefined || value === null) continue
    entry[key] = typeof value === 'string' ? value.slice(0, 120) : value
  }
  console.log(JSON.stringify(entry))
}
