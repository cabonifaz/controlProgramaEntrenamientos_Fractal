import { sessions as defaultSessions, sessionToUser } from '../session.js'

// La sesion viaja en una cookie HttpOnly (ver session.js), ya no en el
// header Authorization. 401 'session_required' = no hay sesion vigente: la
// pantalla manda al usuario a /auth/sso/login (o al login antiguo).
export function makeAuthenticate(sessions = defaultSessions) {
  return async function authenticate(req, res, next) {
    try {
      const found = await sessions.load(req)
      if (!found) return res.status(401).json({ message: 'session_required' })
      req.user = sessionToUser(found.row)
      req.sessionIdHash = found.idHash
      req.sessionRow = found.row
      next()
    } catch {
      res.status(500).json({ message: 'Unexpected server error' })
    }
  }
}

export const authenticate = makeAuthenticate()
