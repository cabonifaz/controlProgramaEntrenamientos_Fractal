import { SESSION_EXPIRED_EVENT } from './session'

// La sesion va en una cookie HttpOnly que el navegador envia solo
// (credentials: 'same-origin'). El parametro `token` que siguen pasando las
// pantallas ya no se usa: se conserva para no tocar cada llamada.

// 401 'session_required' = el servidor ya no tiene una sesion vigente: se
// avisa a la app para que vuelva al ingreso.
function notifyIfSessionRejected(response, data) {
  if (response.status === 401 && data?.message === 'session_required') window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
}

export async function apiRequest(path, { method = 'GET', body } = {}) {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    notifyIfSessionRejected(response, data)
    throw new Error(data.message || `Request failed (${response.status})`)
  }
  return data
}

// Sin Content-Type manual: el navegador arma el boundary de multipart solo
// cuando el body es un FormData real.
export async function apiUpload(path, { formData } = {}) {
  const response = await fetch(path, { method: 'POST', credentials: 'same-origin', body: formData })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    notifyIfSessionRejected(response, data)
    throw new Error(data.message || `Request failed (${response.status})`)
  }
  return data
}

async function failFrom(response) {
  const data = await response.json().catch(() => ({}))
  notifyIfSessionRejected(response, data)
  throw new Error(data.message || `Request failed (${response.status})`)
}

// Descarga un archivo de un endpoint autenticado y lo guarda con su nombre.
export async function apiDownload(path, { filename } = {}) {
  const response = await fetch(path, { credentials: 'same-origin' })
  if (!response.ok) await failFrom(response)
  const disposition = response.headers.get('Content-Disposition') || ''
  const name = filename || disposition.match(/filename="([^"]+)"/)?.[1] || 'archivo'
  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Trae un archivo privado como blob (p. ej. una imagen de evidencia).
export async function apiBlob(path) {
  const response = await fetch(path, { credentials: 'same-origin' })
  if (!response.ok) await failFrom(response)
  return response.blob()
}
