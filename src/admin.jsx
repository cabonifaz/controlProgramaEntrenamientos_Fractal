import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, Calendar, ImagePlus, Paperclip, Users as UsersIcon } from 'lucide-react'
import { apiBlob, apiDownload, apiRequest, apiUpload } from './api'
import { CHANGE_REASONS, MyInstructorAbsences } from './indicators.jsx'
import { formatDay } from './progress.jsx'
import { ClassroomPanel, JoinButton } from './classroom.jsx'
import { AiMaterialGenerator } from './aiMaterial.jsx'
import { TopicsEditor } from './topicsEditor.jsx'
import { RescheduleButton } from './reschedule.jsx'
import { buildMaterialPrompt, DEFAULT_PROMPT_OPTIONS, MATERIAL_LEVELS, SKILL_NAME, suggestedBatchSize } from './materialPrompt'
import { BANNER_STYLES, buildBannerPrompt, DEFAULT_BANNER_OPTIONS } from './bannerPrompt'
import { DEFAULT_ACCENT, PALETTE_PRESETS, readableTextOn, resolvePalette } from './palette'

function useList(path, token) {
  const [items, setItems] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!path) return
    let cancelled = false
    setLoading(true)
    setError('')
    apiRequest(path, { token })
      .then((res) => { if (!cancelled) setItems(res.data || []) })
      .catch((err) => { if (!cancelled) setError(err.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [path, token, reloadKey])

  return { items, error, loading, reload: () => setReloadKey((k) => k + 1) }
}

function useCatalog(code, token) {
  const { items } = useList(`/api/catalogs/${code}`, token)
  return items
}

// Traduce los codigos que vienen de SIGNAL en los SPs (snake_case tecnico)
// a un mensaje legible. Si no esta mapeado, se muestra tal cual (mejor un
// codigo en ingles que nada).
const ERROR_MESSAGES = {
  not_authorized: 'No tienes permiso para esta acción.',
  role_not_allowed_for_actor: 'Ese rol no está permitido para quien lo crea.',
  tenant_required: 'Debes seleccionar un tenant.',
  tenant_mismatch: 'Ese registro pertenece a otro tenant.',
  tenant_not_found: 'Tenant no encontrado.',
  tenant_inactive: 'El tenant está inactivo.',
  invalid_status: 'Estado inválido.',
  instructor_invalid: 'El instructor seleccionado no es válido.',
  instructor_not_available: 'El instructor no está disponible en ese horario.',
  instructor_schedule_conflict: 'Ese instructor ya tiene otro grupo en ese horario, aunque sea de otro componente.',
  schedule_closed: 'El horario de este programa está cerrado. Reábrelo para volver a generarlo.',
  availability_locked: 'El horario de este programa ya se cerró: la disponibilidad no se puede cambiar.',
  plan_incomplete: 'El plan no cubre todos los temas. Vuelve a calcular la vista previa.',
  windows_overlap: 'Dos franjas del mismo día se pisan. Ajusta las horas.',
  program_not_active: 'El programa no está vigente (finalizado, cancelado o archivado): no se le asignan profesores.',
  enrolled_in_component: 'Esa persona está inscrita como alumno en este componente: no puede dictarlo.',
  teaches_this_component: 'Esa persona dicta este componente: no puede inscribirse como alumno en él.',
  not_enrolled: 'No estás inscrito como alumno en ningún programa.',
  schedule_clash: 'Se cruza con otra clase que esa persona dicta o cursa a la misma fecha y hora.',
  already_in_component: 'Ya estás inscrito en otro grupo de este componente.',
  availability_outside_window: 'La disponibilidad debe estar dentro de las franjas de clase del programa.',
  plan_conflict: 'El plan cruza clases (mismo profesor el mismo día o dos componentes a la misma hora). Vuelve a calcular la vista previa.',
  student_invalid: 'El alumno seleccionado no es válido.',
  student_not_enrolled_in_program: 'El alumno no está inscrito en el programa.',
  invalid_date_range: 'El rango de fechas no es válido.',
  invalid_schedule_day: 'El horario ingresado no es válido.',
  invalid_color_format: 'El color debe tener formato #RRGGBB.',
  schedule_not_configured: 'Este grupo todavía no tiene un horario semanal. Ve a "Ver horario" (o al horario semanal del programa) y arrastra al menos un bloque antes de generar fechas.',
  schedule_generation_failed: 'No se pudieron generar las fechas con el horario configurado.',
  date_is_holiday: 'Esa fecha es un feriado.',
  sso_tenant_in_use: 'Ese ID del Baúl ya está asignado a otro tenant.',
  slot_not_available: 'Esa fecha ya no está libre. Elige otra.',
  topic_not_reschedulable: 'Esta clase ya se dictó o se canceló: no se puede reprogramar.',
  reschedule_not_pending: 'Esta reprogramación ya se resolvió.',
  group_has_class_that_day: 'El grupo ya tiene otra clase ese día.',
  invalid_reschedule: 'Revisa la fecha y las horas.',
  email_already_exists: 'Ese correo ya está registrado.',
  slug_already_exists: 'Ese slug ya está en uso.',
  holiday_already_exists: 'Ese feriado ya existe.',
  already_enrolled: 'Ya está inscrito.',
  leave_not_pending: 'Ese permiso ya no está pendiente.',
  leave_already_requested: 'Ya avisaste que no asistirás a esa clase.',
  target_not_found: 'No se encontró el registro.',
  program_not_found: 'Programa no encontrado.',
  token_not_found: 'El token ya no existe.',
  slack_webhook_required: 'Pega la URL del webhook de Slack.',
  slack_webhook_invalid: 'La URL no es un webhook de Slack. Debe empezar con https://hooks.slack.com/services/',
  slack_send_failed: 'Slack no aceptó el mensaje. Revisa que el webhook siga activo.',
  slack_not_configured: 'Primero guarda el webhook de este programa.',
  topic_not_found: 'El tema ya no existe.',
  topic_has_activity: 'No se puede quitar: el tema ya se dictó o tiene asistencia registrada. Si no se dará, cámbialo a Cancelado.',
  name_required: 'Ponle un nombre al token (por ejemplo, la aplicación que lo usará).',
  component_not_found: 'Componente no encontrado.',
  group_not_found: 'Grupo no encontrado.',
  tenant_branding_unavailable: 'No se pudo cargar la marca del tenant.',
  invalid_file_type: 'Tipo de archivo no permitido.',
  upload_failed: 'No se pudo subir el archivo.',
  invalid_zip: 'El archivo no es un ZIP válido.',
  material_missing_topics: 'El ZIP no tiene ningún tema-01.html, tema-02.html… en la raíz. Revisa la plantilla.',
  material_invalid_path: 'El ZIP contiene rutas no permitidas (por ejemplo "../").',
  material_too_large: 'El ZIP es demasiado grande (máximo 50 MB comprimido y 300 MB descomprimido).',
  material_not_found: 'Este componente no tiene material subido.',
  content_empty: 'No se encontró contenido JSON en lo que pegaste. Pega el bloque ```json que te dio la IA.',
  content_rejected: 'Ningún tema se pudo importar. Revisa los errores de abajo y pide a la IA que los corrija.',
  temario_empty: 'Este componente todavía no tiene temario cargado.',
  invalid_slug: 'El link solo puede tener minúsculas, números y guiones (por ejemplo: full-stack-2026).',
  slug_required: 'Para publicar la web, define primero su link.',
  pre_enrollment_not_pending: 'Esa preinscripción ya fue resuelta.',
  invalid_linkedin_url: 'El LinkedIn debe ser un link https://www.linkedin.com/...',
  invalid_github_url: 'El GitHub debe ser un link https://github.com/...',
  invalid_portfolio_url: 'El portafolio debe ser un link que empiece con https://',
  invalid_contact_email: 'El correo de contacto no es válido.',
  invalid_phone: 'El teléfono solo puede tener números, espacios y + ( ) -.',
  topic_not_taught_yet: 'Podrás calificar esta clase cuando se dicte.',
  feedback_daily_limit: 'Llegaste al máximo de 10 comentarios por día. Intenta mañana.',
  feedback_too_long: 'El comentario puede tener hasta 500 caracteres.',
  feedback_empty: 'Escribe tu comentario.',
  class_already_passed: 'Esa clase ya pasó: el administrador debe registrar la inasistencia.',
  absence_already_recorded: 'Ya hay una inasistencia registrada para esa clase.',
  reason_required: 'Escribe el motivo.',
  invalid_change_reason: 'Elige un motivo válido para el cambio.',
  image_too_large: 'La imagen supera los 5 MB.',
  title_required: 'El tema no puede quedar vacío.',
  contact_user_required: 'Elige el contacto del tenant buscándolo entre los usuarios.',
  contact_user_invalid: 'El contacto debe ser un usuario activo de la plataforma.',
  temario_sheet_not_found: 'El Excel no tiene la hoja del temario exportado (columnas "ID componente", "N°" y "Tema"). Usa el archivo de "Exportar temario".',
}

export function ErrorNote({ message }) {
  if (!message) return null
  return <p className="form-error">{ERROR_MESSAGES[message] || message}</p>
}

function StatusPill({ label }) {
  if (!label) return null
  return <span className="pill">{label}</span>
}

// El servidor guarda el archivo en un volumen persistente (UPLOADS_DIR), no
// en el disco efimero del contenedor: sobrevive a los redeploys de Railway.
function LogoUploader({ session, tenantId, currentLogoUrl, onUploaded }) {
  const { token } = session
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')

  async function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setUploading(true)
    try {
      const formData = new FormData()
      formData.append('logo', file)
      const res = await apiUpload(`/api/tenants/${tenantId}/logo`, { token, formData })
      onUploaded?.(res.logoUrl)
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  return (
    <div className="logo-uploader">
      {currentLogoUrl && <img src={currentLogoUrl} alt="Logo" className="logo-preview" />}
      <label className="btn-mini logo-upload-label">
        {uploading ? 'Subiendo…' : currentLogoUrl ? 'Cambiar logo' : 'Subir logo'}
        <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={handleFile} hidden />
      </label>
      {error && <ErrorNote message={error} />}
    </div>
  )
}

// Plantilla publica (sin token: es un link normal, sin datos sensibles) +
// carga que reusa el mismo SP fila a fila que el formulario manual. Los
// errores de negocio se listan por fila; el resto del archivo igual se procesa.
function ExcelImportBox({ session, templateUrl, importUrl, onImported }) {
  const { token } = session
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  async function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setResult(null)
    setUploading(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const res = await apiUpload(importUrl, { token, formData })
      setResult(res)
      onImported?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const failedRows = result?.results.filter((r) => !r.ok) || []
  const withInvitation = result?.results.filter((r) => r.ok && r.invitationUrl) || []

  return (
    <div className="excel-import">
      <div className="excel-import-actions">
        <a className="btn-mini" href={templateUrl} download>Descargar plantilla</a>
        <label className="btn-mini logo-upload-label">
          {uploading ? 'Cargando…' : 'Cargar Excel'}
          <input type="file" accept=".xlsx" onChange={handleFile} hidden />
        </label>
      </div>
      <ErrorNote message={error} />
      {result && (
        <div className="excel-import-result">
          <p className={failedRows.length ? 'form-error' : 'temp-password-box'}>
            {result.created} creado(s), {result.failed} con error.
          </p>
          {failedRows.length > 0 && (
            <ul className="excel-import-errors">
              {failedRows.map((r) => <li key={r.row}>Fila {r.row}: {r.message}</li>)}
            </ul>
          )}
          {withInvitation.length > 0 && (
            <div className="temp-password-box">
              Enlaces de invitación (cada persona crea su contraseña con el suyo; vencen en 7 días):
              <ul className="excel-import-errors invitation-list">
                {withInvitation.map((r) => (
                  <li key={r.row}>
                    <strong>{r.email}</strong>{' '}
                    <button type="button" className="btn-mini" onClick={() => copyText(r.invitationUrl)}>Copiar enlace</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// Exportar el temario real del programa y volver a cargarlo corregido
// (actualiza por componente + N° de tema; ver /api/programs/:id/temario).
function TemarioExcelBox({ session, program }) {
  const { token } = session
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  async function handleExport() {
    setError('')
    setBusy('export')
    try {
      await apiDownload(`/api/programs/${program.id}/temario/export`, { token, filename: `temario-${program.name}.xlsx` })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  async function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setResult(null)
    setBusy('import')
    try {
      const formData = new FormData()
      formData.append('file', file)
      setResult(await apiUpload(`/api/programs/${program.id}/temario/import`, { token, formData }))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
      e.target.value = ''
    }
  }

  const failedRows = result?.results.filter((r) => !r.ok) || []

  return (
    <div className="excel-import">
      <div className="excel-import-actions">
        <button type="button" className="btn-mini" onClick={handleExport} disabled={busy !== ''}>{busy === 'export' ? 'Exportando…' : 'Exportar temario (Excel)'}</button>
        <label className="btn-mini logo-upload-label">
          {busy === 'import' ? 'Cargando…' : 'Cargar temario corregido'}
          <input type="file" accept=".xlsx" onChange={handleFile} disabled={busy !== ''} hidden />
        </label>
      </div>
      <ErrorNote message={error} />
      {result && (
        <div className="excel-import-result">
          <p className={failedRows.length ? 'form-error' : 'temp-password-box'}>
            {result.updated} tema(s) corregido(s), {result.unchanged} sin cambios, {result.failed} con error.
          </p>
          {failedRows.length > 0 && (
            <ul className="excel-import-errors">
              {failedRows.map((r) => <li key={r.row}>Fila {r.row}: {ERROR_MESSAGES[r.message] || r.message}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

// Carga completa: un solo Excel (Componentes + hoja de horario con fecha/
// hora reales) crea o actualiza componentes, su grupo por defecto, todo
// el temario con fecha real, y el horario semanal recurrente de cada
// grupo. Resumen mas rico que ExcelImportBox: tres bloques (componentes,
// temas, horario) en vez de uno.
function FullProgramImportBox({ session, program, onImported }) {
  const { token } = session
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  async function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setResult(null)
    setUploading(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const res = await apiUpload(`/api/programs/${program.id}/full-import`, { token, formData })
      setResult(res)
      onImported?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  function Block({ title, summary }) {
    if (!summary) return null
    const failedRows = summary.results.filter((r) => !r.ok)
    return (
      <div className="excel-import-block">
        <strong>{title}:</strong> {summary.created} creado(s), {summary.failed} con error.
        {failedRows.length > 0 && (
          <ul className="excel-import-errors">
            {failedRows.map((r, i) => <li key={i}>{r.row ? `Fila ${r.row}: ` : ''}{r.message}</li>)}
          </ul>
        )}
      </div>
    )
  }

  return (
    <div className="excel-import">
      <div className="excel-import-actions">
        <a className="btn-mini" href="/api/templates/program-full" download>Descargar plantilla</a>
        <label className="btn-mini logo-upload-label">
          {uploading ? 'Cargando…' : 'Cargar Excel completo'}
          <input type="file" accept=".xlsx" onChange={handleFile} hidden />
        </label>
      </div>
      <ErrorNote message={error} />
      {result && (
        <div className="excel-import-result">
          <Block title="Feriados" summary={result.holidays} />
          <Block title="Componentes" summary={result.components} />
          <Block title="Temario" summary={result.topics} />
          <Block title="Horario semanal" summary={result.scheduleDays} />
        </div>
      )}
    </div>
  )
}

function BrandColorPicker({ session, tenantId, currentColor, onSaved }) {
  const { token } = session
  const [color, setColor] = useState(currentColor || '#f4a500')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { setColor(currentColor || '#f4a500') }, [currentColor])

  async function handleChange(e) {
    const next = e.target.value
    setColor(next)
    setSaving(true)
    setError('')
    try {
      await apiRequest(`/api/tenants/${tenantId}/brand-color`, { method: 'POST', token, body: { brandColor: next } })
      onSaved?.(next)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="color-picker">
      <input type="color" value={color} onChange={handleChange} title="Color de marca" />
      {saving && <small className="muted">Guardando…</small>}
      {error && <ErrorNote message={error} />}
    </div>
  )
}

// El link es publico (sin sesion) porque justamente sirve para llegar al
// login de ESE tenant: el backend igual valida ahi que la cuenta pertenezca
// a este tenant antes de autenticar a nadie.
function TenantLoginLink({ slug }) {
  const [copied, setCopied] = useState(false)
  const url = `${window.location.origin}/t/${slug}`

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard API puede fallar por permisos/contexto; no bloquea el flujo.
    }
  }

  return (
    <div className="tenant-link">
      <code title={url}>{url}</code>
      <button type="button" className="btn-mini" onClick={handleCopy}>{copied ? 'Copiado' : 'Copiar'}</button>
    </div>
  )
}

const EMPTY_TENANT_FORM = { name: '', slug: '', contactUserId: '', timezone: '' }

// Identificador del tenant en el Baul (claim tenant_id del SSO). Sin el, los
// usuarios de este tenant no pueden entrar por el Baul.
function SsoTenantField({ token, tenant, onSaved, onError }) {
  const [value, setValue] = useState(tenant.sso_tenant_id || '')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setValue(tenant.sso_tenant_id || '') }, [tenant.sso_tenant_id])
  const dirty = value.trim() !== (tenant.sso_tenant_id || '')
  async function save(e) {
    e.preventDefault()
    if (!dirty || busy) return
    setBusy(true)
    try {
      await apiRequest(`/api/tenants/${tenant.id}/sso`, { method: 'PUT', token, body: { ssoTenantId: value.trim() || null } })
      onSaved()
    } catch (err) {
      onError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="sso-tenant-field" onSubmit={save}>
      <input aria-label={`ID en el Baúl de ${tenant.name}`} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Sin vincular" maxLength={100} pattern="[A-Za-z0-9._:\-]*" />
      {dirty && <button type="submit" className="btn-mini" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>}
    </form>
  )
}

export function TenantsPanel({ session, navigate }) {
  const { token } = session
  const { items, error, loading, reload } = useList('/api/tenants', token)
  // El contacto de un tenant es un usuario de la plataforma: se elige buscándolo.
  const { items: users } = useList('/api/users', token)
  const contactOptions = useMemo(() => users.filter((u) => u.is_active), [users])
  const [form, setForm] = useState(EMPTY_TENANT_FORM)
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleCreate(e) {
    e.preventDefault()
    setFormError('')
    if (!form.contactUserId) {
      setFormError('contact_user_required')
      return
    }
    setSubmitting(true)
    try {
      await apiRequest('/api/tenants', { method: 'POST', token, body: { ...form, contactUserId: Number(form.contactUserId) } })
      setForm(EMPTY_TENANT_FORM)
      reload()
    } catch (err) {
      setFormError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function changeContact(tenant, contactUserId) {
    if (!contactUserId || String(contactUserId) === String(tenant.contact_user_id)) return
    setFormError('')
    try {
      await apiRequest(`/api/tenants/${tenant.id}/contact`, { method: 'POST', token, body: { contactUserId: Number(contactUserId) } })
      reload()
    } catch (err) {
      setFormError(err.message)
    }
  }

  async function toggleStatus(tenant) {
    const nextStatus = tenant.status_code === 'active' ? 'inactive' : 'active'
    try {
      await apiRequest(`/api/tenants/${tenant.id}/status`, { method: 'POST', token, body: { statusCode: nextStatus } })
      reload()
    } catch (err) {
      setFormError(err.message)
    }
  }

  return (
    <div className="admin-wrap">
      <section className="panel admin-form-panel">
        <h3>Nuevo tenant</h3>
        <form className="admin-form" onSubmit={handleCreate}>
          <label>Nombre<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
          <label>Slug<input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="fractal-peru" required /></label>
          <label className="full-field tenant-contact-field">Contacto (usuario de la plataforma)
            <SearchSelect
              options={contactOptions}
              value={form.contactUserId}
              onChange={(id) => setForm({ ...form, contactUserId: id })}
              placeholder="Buscar por nombre o email…"
              allowEmpty={false}
            />
          </label>
          <label>Zona horaria<input value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} placeholder="America/Lima" /></label>
          <ErrorNote message={formError} />
          <button className="primary" disabled={submitting}>{submitting ? 'Creando…' : 'Crear tenant'}</button>
        </form>
      </section>
      <section className="panel">
        <h3>Tenants</h3>
        <ErrorNote message={error} />
        {loading ? <p className="muted">Cargando…</p> : (
          <div className="table-fit">
          <table className="admin-table">
            <thead><tr><th>Nombre</th><th>Slug</th><th>Estado</th><th>Contacto</th><th>Logo</th><th>Color</th><th>Link de acceso</th><th title="tenant_id que envía el SSO del Baúl">ID en el Baúl</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {items.map((t) => (
                <tr key={t.id}>
                  <td>{t.name}</td>
                  <td>{t.slug}</td>
                  <td><StatusPill label={t.status_label} /></td>
                  <td className="tenant-contact-cell">
                    <SearchSelect
                      options={contactOptions}
                      value={t.contact_user_id ? String(t.contact_user_id) : ''}
                      onChange={(id) => changeContact(t, id)}
                      placeholder={t.contact_user_id ? 'Buscar…' : (t.contact_email ? `${t.contact_email} (sin usuario)` : 'Elegir contacto…')}
                      allowEmpty={false}
                    />
                  </td>
                  <td><LogoUploader session={session} tenantId={t.id} currentLogoUrl={t.logo_path ? `/uploads/${t.logo_path}` : null} onUploaded={reload} /></td>
                  <td><BrandColorPicker session={session} tenantId={t.id} currentColor={t.brand_color} onSaved={reload} /></td>
                  <td><TenantLoginLink slug={t.slug} /></td>
                  <td><SsoTenantField token={token} tenant={t} onSaved={reload} onError={setFormError} /></td>
                  <td className="row-actions stack">
                    <button className="btn-mini" onClick={() => navigate?.('Usuarios', { tenantId: t.id })} title={`Ver los usuarios de ${t.name}`}>Usuarios ({t.user_count ?? 0})</button>
                    <button className="btn-mini" onClick={() => toggleStatus(t)}>{t.status_code === 'active' ? 'Desactivar' : 'Activar'}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
    </div>
  )
}

const ROLE_LABELS = { super_admin: 'Super admin', tenant_admin: 'Admin de tenant', instructor: 'Instructor', student: 'Alumno' }

function formatDateTime(value) {
  if (!value) return ''
  const d = new Date(String(value).replace(' ', 'T'))
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

// Enlace personal para que la persona cree su contrasena (no hay correo:
// el admin lo copia o lo comparte por WhatsApp).
function InvitationLinkBox({ invitation, onClose }) {
  const [copied, setCopied] = useState(false)
  const { invitationUrl, email, fullName, expiresAt, isReset } = invitation
  const message = isReset
    ? `Hola${fullName ? ` ${fullName}` : ''}, usa este enlace para crear tu nueva contraseña: ${invitationUrl}`
    : `Hola${fullName ? ` ${fullName}` : ''}, te invitamos a la plataforma de entrenamiento. Crea tu contraseña aquí: ${invitationUrl}`
  return (
    <div className="invitation-box" role="status">
      <div className="invitation-box-head">
        <strong>{isReset ? 'Enlace para crear una nueva contraseña' : 'Invitación lista'} · {email}</strong>
        {onClose && <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">×</button>}
      </div>
      {invitation.emailSent && <p className="invitation-mailed">Se envió por correo a <strong>{invitation.emailTo || email}</strong>.</p>}
      <p className="muted small-note">{invitation.emailSent ? 'También puedes copiarlo o compartirlo' : 'Compártelo con la persona'}: al abrirlo crea su propia contraseña y entra. Es de un solo uso{expiresAt ? ` y vence el ${formatDateTime(expiresAt)}` : ''}.</p>
      <div className="invitation-box-link">
        <code>{invitationUrl}</code>
        <button type="button" className="btn-mini" onClick={async () => setCopied(await copyText(invitationUrl))}>{copied ? '¡Copiado!' : 'Copiar enlace'}</button>
        <a className="btn-mini" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">WhatsApp</a>
      </div>
    </div>
  )
}

// Perfil publico de un instructor (foto, cargo, bio, LinkedIn) que se
// muestra en la web publica de los programas donde dicta. Solo admins.
function InstructorProfileModal({ session, user, onClose, onSaved }) {
  const { token } = session
  const [form, setForm] = useState({ headline: user.public_headline || '', bio: user.public_bio || '', linkedinUrl: user.linkedin_url || '' })
  const [photoUrl, setPhotoUrl] = useState(user.photo_path ? `/uploads/${user.photo_path}` : null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  async function handleSave(e) {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      await apiRequest(`/api/users/${user.id}/public-profile`, { method: 'POST', token, body: form })
      onSaved?.()
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handlePhoto(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setUploading(true)
    try {
      const formData = new FormData()
      formData.append('image', file)
      const res = await apiUpload(`/api/users/${user.id}/photo`, { token, formData })
      setPhotoUrl(res.photoUrl)
      onSaved?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  return (
    <Modal title={`Perfil público — ${user.full_name}`} onClose={onClose}>
      <div className="instructor-photo-row">
        {photoUrl ? <img src={photoUrl} alt={user.full_name} className="instructor-photo" /> : <div className="instructor-photo instructor-photo-empty">{user.full_name.split(' ').map((x) => x[0]).slice(0, 2).join('')}</div>}
        <label className="btn-mini logo-upload-label">
          {uploading ? 'Subiendo…' : photoUrl ? 'Cambiar foto' : 'Subir foto'}
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handlePhoto} disabled={uploading} hidden />
        </label>
        <span className="muted small-note">Cuadrada, mín. 400×400 px (PNG, JPG o WEBP).</span>
      </div>
      <form className="admin-form" onSubmit={handleSave}>
        <label className="full-field">Cargo / titular
          <input value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} maxLength={160} placeholder="Ej.: Arquitecto cloud · 10 años en banca" />
        </label>
        <label className="full-field">Biografía
          <textarea rows={5} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} maxLength={2000} placeholder="Experiencia, especialidad y logros relevantes para los alumnos." />
        </label>
        <label className="full-field">LinkedIn (opcional)
          <input value={form.linkedinUrl} onChange={(e) => setForm({ ...form, linkedinUrl: e.target.value })} placeholder="https://www.linkedin.com/in/..." />
        </label>
        <ErrorNote message={error} />
        <button className="primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar perfil'}</button>
      </form>
    </Modal>
  )
}

// Valor del filtro de tenant para los super admins (no pertenecen a ninguno).
const NO_TENANT = 'none'

// "Olvide mi clave": solicitudes pendientes. Generar el enlace lo muestra
// para copiarlo y compartirlo, y cierra la solicitud.
function PasswordResetRequests({ token, onLink }) {
  const { items, reload } = useList('/api/password-reset-requests', token)
  const [error, setError] = useState('')
  if (!items.length) return null
  async function act(request, action) {
    setError('')
    try {
      const res = await apiRequest(`/api/password-reset-requests/${request.id}/${action}`, { method: 'POST', token })
      if (action === 'link') onLink({ ...res.data, email: request.email, fullName: request.full_name, isReset: true, fromResetRequest: true })
      reload()
    } catch (err) {
      setError(err.message)
    }
  }
  return (
    <section className="panel pwreset-panel">
      <h3>Solicitudes de recuperación de clave <span className="nav-badge">{items.length}</span></h3>
      <p className="muted">Estas personas olvidaron su contraseña. Genera un enlace de un solo uso y compártelo por un canal en el que confíes (WhatsApp, chat interno…).</p>
      <ErrorNote message={error} />
      <ul className="pwreset-list">
        {items.map((r) => (
          <li key={r.id}>
            <div>
              <strong>{r.full_name}</strong>
              <span className="muted">{r.email} · {r.role_label}{r.tenant_name ? ` · ${r.tenant_name}` : ''}</span>
              <small className="muted">Pidió el {formatDateTime(r.created_at)}{r.requests > 1 ? ` · ${r.requests} veces` : ''}</small>
            </div>
            <div className="row-actions">
              <button type="button" className="primary btn-compact" onClick={() => act(r, 'link')}>Generar enlace</button>
              <button type="button" className="btn-mini" onClick={() => act(r, 'dismiss')}>Descartar</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function UsersPanel({ session, navParams }) {
  const { token, profile } = session
  const isSuperAdmin = profile.roleCode === 'super_admin'
  const { items, error, loading, reload } = useList('/api/users', token)
  const { items: tenants } = useList(isSuperAdmin ? '/api/tenants' : '', token)
  // Desde Tenants se llega con el tenant ya elegido.
  const [tenantFilter, setTenantFilter] = useState(() => (navParams?.tenantId ? String(navParams.tenantId) : ''))
  const [roleFilter, setRoleFilter] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => { if (navParams?.tenantId) setTenantFilter(String(navParams.tenantId)) }, [navParams])
  const [form, setForm] = useState(() => ({ fullName: '', email: '', roleCode: isSuperAdmin ? 'tenant_admin' : 'instructor', tenantId: navParams?.tenantId ? String(navParams.tenantId) : '' }))
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [invitation, setInvitation] = useState(null)
  const [profileUser, setProfileUser] = useState(null)

  async function handleCreate(e) {
    e.preventDefault()
    setFormError('')
    setSubmitting(true)
    try {
      const res = await apiRequest('/api/users', {
        method: 'POST', token,
        body: { ...form, tenantId: isSuperAdmin ? (form.tenantId ? Number(form.tenantId) : null) : profile.tenantId },
      })
      setInvitation({ ...res.data, fullName: form.fullName.trim() })
      setForm({ fullName: '', email: '', roleCode: isSuperAdmin ? 'tenant_admin' : 'instructor', tenantId: tenantFilter && tenantFilter !== NO_TENANT ? tenantFilter : '' })
      reload()
    } catch (err) {
      setFormError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function toggleActive(user) {
    try {
      await apiRequest(`/api/users/${user.id}/active`, { method: 'POST', token, body: { isActive: !user.is_active } })
      reload()
    } catch (err) {
      setFormError(err.message)
    }
  }

  // Invitacion pendiente/vencida: enlace nuevo. Usuario activo que perdio
  // el acceso: enlace para crear una contrasena nueva (no hay temporales).
  async function generateLink(user) {
    setFormError('')
    try {
      const res = await apiRequest(`/api/users/${user.id}/invitation`, { method: 'POST', token })
      setInvitation({ ...res.data, email: user.email, fullName: user.full_name, isReset: !user.invitation_status })
      reload()
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      setFormError(err.message)
    }
  }

  const roleOptions = isSuperAdmin ? ['tenant_admin', 'instructor', 'student', 'super_admin'] : ['instructor', 'student']

  const visibleUsers = useMemo(() => {
    const term = search.trim().toLowerCase()
    return items.filter((u) => {
      if (tenantFilter === NO_TENANT ? u.tenant_id : tenantFilter && String(u.tenant_id) !== tenantFilter) return false
      if (roleFilter && u.role_code !== roleFilter) return false
      return !term || u.full_name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term)
    })
  }, [items, tenantFilter, roleFilter, search])
  const filteredTenant = tenants.find((t) => String(t.id) === tenantFilter)

  return (
    <div className="admin-wrap">
      <PasswordResetRequests token={token} onLink={setInvitation} />
      {invitation?.fromResetRequest && <InvitationLinkBox invitation={invitation} onClose={() => setInvitation(null)} />}
      <section className="panel admin-form-panel">
        <h3>Nuevo usuario</h3>
        <form className="admin-form" onSubmit={handleCreate}>
          <label>Nombre completo<input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required /></label>
          <label>Correo<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
          <label>Rol
            <select value={form.roleCode} onChange={(e) => setForm({ ...form, roleCode: e.target.value })}>
              {roleOptions.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </label>
          {isSuperAdmin && form.roleCode !== 'super_admin' && (
            <label>Tenant
              <select value={form.tenantId} onChange={(e) => setForm({ ...form, tenantId: e.target.value })} required>
                <option value="">Selecciona…</option>
                {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          )}
          <ErrorNote message={formError} />
          <button className="primary" disabled={submitting}>{submitting ? 'Creando…' : 'Crear e invitar'}</button>
        </form>
        <p className="muted small-note">No hace falta definir contraseña: se genera un enlace de invitación para que la persona cree la suya.</p>
        {invitation && !invitation.fromResetRequest && <InvitationLinkBox invitation={invitation} onClose={() => setInvitation(null)} />}
      </section>
      <section className="panel admin-form-panel">
        <h3>Carga masiva</h3>
        <p className="muted">Estudiantes e instructores en un solo Excel. El rol se indica por fila (instructor/estudiante).</p>
        <ExcelImportBox session={session} templateUrl="/api/templates/users" importUrl="/api/users/import" onImported={reload} />
      </section>
      <section className="panel">
        <h3>{filteredTenant ? `Usuarios de ${filteredTenant.name}` : tenantFilter === NO_TENANT ? 'Super admins (sin tenant)' : 'Usuarios'}</h3>
        <div className="users-filters">
          {isSuperAdmin && (
            <label>Tenant
              <select value={tenantFilter} onChange={(e) => setTenantFilter(e.target.value)}>
                <option value="">Todos los tenants</option>
                {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                <option value={NO_TENANT}>Sin tenant (super admins)</option>
              </select>
            </label>
          )}
          <label>Rol
            <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="">Todos los roles</option>
              {roleOptions.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </label>
          <label>Buscar
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nombre o correo" />
          </label>
          <span className="muted users-count" aria-live="polite">{visibleUsers.length} de {items.length} usuarios</span>
        </div>
        <ErrorNote message={error} />
        {loading ? <p className="muted">Cargando…</p> : visibleUsers.length === 0 ? <p className="muted">No hay usuarios con estos filtros.</p> : (
          <div className="table-scroll">
          <div className="table-fit">
          <table className="admin-table">
            <thead><tr><th>Nombre</th><th>Correo</th>{isSuperAdmin && <th>Tenant</th>}<th>Rol</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {visibleUsers.map((u) => (
                <tr key={u.id}>
                  <td>{u.full_name}</td>
                  <td>{u.email}</td>
                  {isSuperAdmin && <td>{u.tenant_name || <span className="muted">—</span>}</td>}
                  <td>{ROLE_LABELS[u.role_code] || u.role_code}</td>
                  <td>
                    {!u.is_active ? <span className="pill pill-inactive">Inactivo</span>
                      : u.invitation_status === 'pending' ? <span className="pill pill-warn" title={`Vence el ${formatDateTime(u.invitation_expires_at)}`}>Invitación pendiente</span>
                      : u.invitation_status === 'expired' ? <span className="pill pill-inactive">Invitación vencida</span>
                      : <span className="pill pill-ok">Activo</span>}
                  </td>
                  <td className="row-actions">
                    <button className="btn-mini" onClick={() => toggleActive(u)}>{u.is_active ? 'Desactivar' : 'Activar'}</button>
                    {u.is_active && (
                      <button className="btn-mini" onClick={() => generateLink(u)} title={u.invitation_status ? 'Genera un enlace nuevo (el anterior deja de servir)' : 'Para que cree una contraseña nueva si perdió el acceso'}>
                        {u.invitation_status ? 'Nuevo enlace' : 'Enlace de contraseña'}
                      </button>
                    )}
                    {u.role_code === 'instructor' && <button className="btn-mini" onClick={() => setProfileUser(u)}>Perfil público</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          </div>
        )}
      </section>
      {profileUser && <InstructorProfileModal session={session} user={profileUser} onClose={() => setProfileUser(null)} onSaved={reload} />}
    </div>
  )
}


function TopicsPanel({ session, group, onBack }) {
  const [reloadKey, setReloadKey] = useState(0)
  return (
    <div className="admin-wrap">
      <button className="text-button crumb-back" onClick={onBack}>← Volver a {group.name}</button>
      <section className="panel te-panel">
        <TopicsEditor key={reloadKey} session={session} group={group} heading={`Temario — ${group.name}`} />
      </section>
      <section className="panel admin-form-panel">
        <h3>Carga masiva</h3>
        <p className="muted">Todo el temario de {group.name} en un solo Excel. Cada tema dura 45 min; la fecha es opcional.</p>
        <ExcelImportBox session={session} templateUrl="/api/templates/topics" importUrl={`/api/groups/${group.id}/topics/import`} onImported={() => setReloadKey((k) => k + 1)} />
      </section>
    </div>
  )
}

// Combo con busqueda al escribir: reemplaza <select> para listas largas de
// instructores/alumnos, donde desplazarse por un desplegable es mala UX.
export function SearchSelect({ options, value, onChange, placeholder, allowEmpty = true, emptyLabel = 'Sin asignar', ariaLabel, disabled = false }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const containerRef = useRef(null)

  useEffect(() => {
    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) { setOpen(false); setQuery('') }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const selected = options.find((o) => String(o.id) === String(value))
  const normalizedQuery = query.trim().toLowerCase()
  const filtered = normalizedQuery
    ? options.filter((o) => o.full_name.toLowerCase().includes(normalizedQuery) || (o.email || '').toLowerCase().includes(normalizedQuery))
    : options

  function pick(id, e) {
    // Si el buscador esta dentro de un <label>, el clic en una opcion
    // "activa" el label: re-enfoca el input y el menu se vuelve a abrir.
    e?.preventDefault()
    onChange(id)
    setOpen(false)
    setQuery('')
  }

  return (
    <div className="search-select" ref={containerRef}>
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        disabled={disabled}
        placeholder={placeholder || 'Buscar…'}
        value={open ? query : (selected ? selected.full_name : '')}
        onFocus={() => setOpen(true)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { setOpen(false); setQuery(''); e.currentTarget.blur() }
          if (e.key === 'Enter' && open) { e.preventDefault(); if (filtered[0]) pick(String(filtered[0].id), e) }
        }}
      />
      {open && !disabled && (
        <div className="search-select-menu" role="listbox">
          {allowEmpty && <div className="search-select-option muted" role="option" aria-selected={!value} onClick={(e) => pick('', e)}>— {emptyLabel} —</div>}
          {filtered.map((o) => (
            <div key={o.id} className="search-select-option" role="option" aria-selected={String(o.id) === String(value)} onClick={(e) => pick(String(o.id), e)}>
              {o.full_name}{o.email ? <small> · {o.email}</small> : null}
            </div>
          ))}
          {filtered.length === 0 && <div className="search-select-empty">Sin resultados</div>}
        </div>
      )}
    </div>
  )
}

const WEEKDAY_LABELS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0]
const SCHEDULE_SLOT_MINUTES = 30
const SCHEDULE_START_HOUR = 7
const SCHEDULE_END_HOUR = 21
// Minuto-del-dia de inicio de cada franja de 30 min entre 07:00 y 21:00.
const SCHEDULE_SLOTS = Array.from(
  { length: ((SCHEDULE_END_HOUR - SCHEDULE_START_HOUR) * 60) / SCHEDULE_SLOT_MINUTES },
  (_, i) => SCHEDULE_START_HOUR * 60 + i * SCHEDULE_SLOT_MINUTES,
)

function pad2(n) { return String(n).padStart(2, '0') }
function minutesToTime(mins) { return `${pad2(Math.floor(mins / 60))}:${pad2(mins % 60)}` }
function timeToMinutes(t) { const [h, m] = (t || '00:00').split(':').map(Number); return h * 60 + (m || 0) }

// Grilla semanal en franjas de 30 min: clic y arrastre vertical dentro de un
// dia va "pintando" el bloque (no solo horas completas). Al soltar el mouse
// se manda el rango completo; el servidor decide si el instructor choca con
// otro grupo suyo (ON DUPLICATE KEY reemplaza el bloque previo de ese dia).
function GroupSchedulePanel({ session, group }) {
  const { token } = session
  const { items, error, loading, reload } = useList(`/api/groups/${group.id}/schedule-days`, token)
  const [dropError, setDropError] = useState('')
  const [drag, setDrag] = useState(null) // { weekday, startIdx, endIdx }
  const dragRef = useRef(null)
  dragRef.current = drag

  function cellFor(weekday, slotStart) {
    return items.find((d) => d.weekday === weekday && timeToMinutes(d.start_time) <= slotStart && slotStart < timeToMinutes(d.end_time))
  }

  async function assign(weekday, startTime, endTime) {
    setDropError('')
    try {
      await apiRequest(`/api/groups/${group.id}/schedule-days`, { method: 'POST', token, body: { weekday, startTime, endTime } })
      reload()
    } catch (err) {
      setDropError(err.message)
    }
  }

  async function remove(weekday) {
    setDropError('')
    try {
      await apiRequest(`/api/groups/${group.id}/schedule-days/${weekday}`, { method: 'DELETE', token })
      reload()
    } catch (err) {
      setDropError(err.message)
    }
  }

  useEffect(() => {
    function commit() {
      const current = dragRef.current
      setDrag(null)
      if (!current) return
      const lo = Math.min(current.startIdx, current.endIdx)
      const hi = Math.max(current.startIdx, current.endIdx)
      assign(current.weekday, minutesToTime(SCHEDULE_SLOTS[lo]), minutesToTime(SCHEDULE_SLOTS[hi] + SCHEDULE_SLOT_MINUTES))
    }
    window.addEventListener('mouseup', commit)
    return () => window.removeEventListener('mouseup', commit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group.id])

  function startDrag(weekday, idx) {
    if (cellFor(weekday, SCHEDULE_SLOTS[idx])) return // ocupado: se quita con "x" antes de repintar
    setDrag({ weekday, startIdx: idx, endIdx: idx })
  }

  function extendDrag(weekday, idx) {
    setDrag((current) => (current && current.weekday === weekday ? { ...current, endIdx: idx } : current))
  }

  function isSelecting(weekday, idx) {
    if (!drag || drag.weekday !== weekday) return false
    const lo = Math.min(drag.startIdx, drag.endIdx)
    const hi = Math.max(drag.startIdx, drag.endIdx)
    return idx >= lo && idx <= hi
  }

  return (
    <section className="panel">
      <h3>Horario — {group.name}</h3>
      <p className="muted">Haz clic y arrastra verticalmente sobre un día para pintar el bloque (franjas de 30 min). Un instructor no puede quedar en dos grupos con horario cruzado, sin importar el componente.</p>
      <ErrorNote message={error || dropError} />
      {loading ? <p className="muted">Cargando…</p> : (
        <div className="schedule-grid-scroll">
          <table className="schedule-grid" onMouseLeave={() => setDrag(null)}>
            <thead>
              <tr><th></th>{WEEKDAY_ORDER.map((w) => <th key={w}>{WEEKDAY_LABELS[w]}</th>)}</tr>
            </thead>
            <tbody>
              {SCHEDULE_SLOTS.map((slotStart, idx) => (
                <tr key={slotStart}>
                  <td className="schedule-hour">{slotStart % 60 === 0 ? minutesToTime(slotStart) : ''}</td>
                  {WEEKDAY_ORDER.map((w) => {
                    const cell = cellFor(w, slotStart)
                    const isStart = cell && timeToMinutes(cell.start_time) === slotStart
                    const classes = ['schedule-cell']
                    if (cell) classes.push('filled')
                    if (isSelecting(w, idx)) classes.push('selecting')
                    return (
                      <td
                        key={w}
                        className={classes.join(' ')}
                        onMouseDown={() => startDrag(w, idx)}
                        onMouseEnter={() => extendDrag(w, idx)}
                      >
                        {isStart && (
                          <div className="schedule-block">
                            {cell.start_time.slice(0, 5)}–{cell.end_time.slice(0, 5)}
                            <button className="pill-remove" onMouseDown={(e) => e.stopPropagation()} onClick={() => remove(w)}>×</button>
                          </div>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

const GROUP_COLORS = ['#087fb8', '#f4a500', '#2e8b57', '#8e44ad', '#d35400', '#16a085', '#c0392b', '#2c3e50', '#7f8c8d', '#27ae60']

// Horario semanal de TODO el programa: todos los grupos de todos sus
// componentes en un solo grid, para ir "jalando" y armando la malla
// completa en un solo lugar en vez de entrar grupo por grupo. Se elige un
// grupo de la paleta (queda "armado") y se pinta con clic+arrastre; el
// servidor sigue siendo quien decide si el instructor choca con otro grupo.
// Grilla de configuracion del horario RECURRENTE (dia de semana + hora, sin
// año/mes): sirve para armar el patron semanal de un grupo antes de tener
// fechas reales. El calendario real (por semana, con fechas) es
// ProgramWeeklyCalendar, mas abajo.
function RecurringScheduleGrid({ session, program }) {
  const { token } = session
  const { items: groups, error: groupsError, loading: groupsLoading } = useList(`/api/programs/${program.id}/groups`, token)
  const { items: scheduleDays, error: scheduleError, loading: scheduleLoading, reload: reloadSchedule } = useList(`/api/programs/${program.id}/schedule-days`, token)
  const [selectedGroupId, setSelectedGroupId] = useState(null)
  const [drag, setDrag] = useState(null)
  const [dropError, setDropError] = useState('')
  const dragRef = useRef(null)
  dragRef.current = drag

  useEffect(() => {
    if (selectedGroupId === null && groups.length > 0) setSelectedGroupId(groups[0].group_id)
  }, [groups, selectedGroupId])

  const colorByGroupId = useMemo(() => {
    const map = new Map()
    groups.forEach((g, i) => map.set(g.group_id, GROUP_COLORS[i % GROUP_COLORS.length]))
    return map
  }, [groups])

  function cellFor(weekday, slotStart) {
    return scheduleDays.find((d) => d.weekday === weekday && timeToMinutes(d.start_time) <= slotStart && slotStart < timeToMinutes(d.end_time))
  }

  async function assign(groupId, weekday, startTime, endTime) {
    setDropError('')
    try {
      await apiRequest(`/api/groups/${groupId}/schedule-days`, { method: 'POST', token, body: { weekday, startTime, endTime } })
      reloadSchedule()
    } catch (err) {
      setDropError(err.message)
    }
  }

  async function remove(groupId, weekday) {
    setDropError('')
    try {
      await apiRequest(`/api/groups/${groupId}/schedule-days/${weekday}`, { method: 'DELETE', token })
      reloadSchedule()
    } catch (err) {
      setDropError(err.message)
    }
  }

  useEffect(() => {
    function commit() {
      const current = dragRef.current
      setDrag(null)
      if (!current) return
      const lo = Math.min(current.startIdx, current.endIdx)
      const hi = Math.max(current.startIdx, current.endIdx)
      assign(current.groupId, current.weekday, minutesToTime(SCHEDULE_SLOTS[lo]), minutesToTime(SCHEDULE_SLOTS[hi] + SCHEDULE_SLOT_MINUTES))
    }
    window.addEventListener('mouseup', commit)
    return () => window.removeEventListener('mouseup', commit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [program.id])

  function startDrag(weekday, idx) {
    if (!selectedGroupId || cellFor(weekday, SCHEDULE_SLOTS[idx])) return
    setDrag({ groupId: selectedGroupId, weekday, startIdx: idx, endIdx: idx })
  }

  function extendDrag(weekday, idx) {
    setDrag((current) => (current && current.weekday === weekday ? { ...current, endIdx: idx } : current))
  }

  function isSelecting(weekday, idx) {
    if (!drag || drag.weekday !== weekday) return false
    const lo = Math.min(drag.startIdx, drag.endIdx)
    const hi = Math.max(drag.startIdx, drag.endIdx)
    return idx >= lo && idx <= hi
  }

  return (
    <section className="panel">
        <h3>Horario recurrente (configuración)</h3>
        <p className="muted">Elige un grupo abajo y luego haz clic y arrastra sobre la grilla para pintar su horario semanal (franjas de 30 min). Este patrón sirve para generar fechas de nuevos grupos; el calendario real por semana está en la otra pestaña. Un instructor no puede quedar en dos grupos con horario cruzado.</p>
        <ErrorNote message={groupsError || scheduleError || dropError} />
        {groupsLoading ? <p className="muted">Cargando…</p> : groups.length === 0 ? <p className="muted">Este programa todavía no tiene componentes con grupos.</p> : (
          <>
            <div className="group-palette">
              {groups.map((g) => (
                <button
                  key={g.group_id}
                  type="button"
                  className={g.group_id === selectedGroupId ? 'group-chip active' : 'group-chip'}
                  style={{ '--chip-color': colorByGroupId.get(g.group_id) }}
                  onClick={() => setSelectedGroupId(g.group_id)}
                >
                  {g.component_name} · {g.group_name}
                  <small>{g.instructor_name || 'sin instructor'}</small>
                </button>
              ))}
            </div>
            {scheduleLoading ? <p className="muted">Cargando horario…</p> : (
              <div className="schedule-grid-scroll">
                <table className="schedule-grid" onMouseLeave={() => setDrag(null)}>
                  <thead><tr><th></th>{WEEKDAY_ORDER.map((w) => <th key={w}>{WEEKDAY_LABELS[w]}</th>)}</tr></thead>
                  <tbody>
                    {SCHEDULE_SLOTS.map((slotStart, idx) => (
                      <tr key={slotStart}>
                        <td className="schedule-hour">{slotStart % 60 === 0 ? minutesToTime(slotStart) : ''}</td>
                        {WEEKDAY_ORDER.map((w) => {
                          const cell = cellFor(w, slotStart)
                          const isStart = cell && timeToMinutes(cell.start_time) === slotStart
                          const group = cell && groups.find((g) => g.group_id === cell.group_id)
                          const color = cell && colorByGroupId.get(cell.group_id)
                          const classes = ['schedule-cell']
                          if (cell) classes.push('filled')
                          if (isSelecting(w, idx)) classes.push('selecting')
                          return (
                            <td
                              key={w}
                              className={classes.join(' ')}
                              style={cell ? { background: `${color}22`, borderColor: color } : undefined}
                              onMouseDown={() => startDrag(w, idx)}
                              onMouseEnter={() => extendDrag(w, idx)}
                            >
                              {isStart && (
                                <div className="schedule-block" style={{ background: color }}>
                                  <span>{group ? `${group.component_name} · ${group.group_name}` : ''} {cell.start_time.slice(0, 5)}–{cell.end_time.slice(0, 5)}</span>
                                  <button className="pill-remove" onMouseDown={(e) => e.stopPropagation()} onClick={() => remove(cell.group_id, w)}>×</button>
                                </div>
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
    </section>
  )
}

// Calendario real, semana por semana: muestra las clases con sus fechas
// verdaderas (viene de sp_topics_list_by_program), no el patron recurrente.
// Es la vista principal al abrir "Horario semanal del programa".
function startOfWeek(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`)
  const day = d.getUTCDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setUTCDate(d.getUTCDate() + diff)
  return d
}
function addDays(date, n) {
  const d = new Date(date)
  d.setUTCDate(d.getUTCDate() + n)
  return d
}
function toISODate(date) { return date.toISOString().slice(0, 10) }
function formatDayLabel(date) {
  return date.toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })
}

function ProgramWeeklyCalendar({ session, program }) {
  const { token } = session
  const { items: topics, loading, error } = useList(`/api/programs/${program.id}/topics`, token)
  const { items: holidays } = useList(program.tenant_id ? `/api/holidays?tenantId=${program.tenant_id}` : '/api/holidays', token)
  const [weekStart, setWeekStart] = useState(null)

  const earliestDate = useMemo(() => {
    const dates = topics.filter((t) => t.scheduled_on).map((t) => t.scheduled_on).sort()
    return dates[0] || null
  }, [topics])

  useEffect(() => {
    if (weekStart === null && earliestDate) setWeekStart(startOfWeek(earliestDate))
  }, [earliestDate, weekStart])

  if (loading) return <p className="muted">Cargando…</p>
  if (!earliestDate) return <p className="muted">Este programa todavía no tiene temario con fechas. Usa la carga completa por Excel o "Generar fechas" en un grupo.</p>
  if (!weekStart) return null

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const holidaySet = new Set(holidays.map((h) => h.holiday_on))
  const topicsByDate = new Map()
  topics.forEach((t) => {
    if (!t.scheduled_on) return
    if (!topicsByDate.has(t.scheduled_on)) topicsByDate.set(t.scheduled_on, [])
    topicsByDate.get(t.scheduled_on).push(t)
  })

  return (
    <div>
      <div className="week-nav">
        <button className="btn-mini" onClick={() => setWeekStart(addDays(weekStart, -7))}>← Semana anterior</button>
        <strong>{formatDayLabel(days[0])} – {formatDayLabel(days[6])}</strong>
        <button className="btn-mini" onClick={() => setWeekStart(addDays(weekStart, 7))}>Semana siguiente →</button>
      </div>
      <ErrorNote message={error} />
      <div className="week-grid">
        {days.map((d) => {
          const iso = toISODate(d)
          const dayTopics = (topicsByDate.get(iso) || []).slice().sort((a, b) => a.component_name.localeCompare(b.component_name))
          const isHoliday = holidaySet.has(iso)
          return (
            <div key={iso} className={isHoliday ? 'week-day holiday' : 'week-day'}>
              <div className="week-day-head">{formatDayLabel(d)}</div>
              {isHoliday && <div className="week-day-holiday-tag">Feriado</div>}
              {dayTopics.length === 0 && !isHoliday && <p className="muted week-day-empty">Sin clases</p>}
              {dayTopics.map((t) => (
                <div key={t.id} className="week-topic">
                  <strong>{t.component_name}</strong>
                  <span>{t.title}</span>
                  <small>{t.group_name}{t.instructor_name ? ` · ${t.instructor_name}` : ''}</small>
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ProgramSchedulePanel({ session, program, onBack }) {
  const [tab, setTab] = useState('calendar')
  return (
    <div className="admin-wrap">
      <button className="text-button crumb-back" onClick={onBack}>← Volver a componentes</button>
      <section className="panel">
        <h3>Horario — {program.name}</h3>
        <div className="tab-row">
          <button className={tab === 'calendar' ? 'tab-button active' : 'tab-button'} onClick={() => setTab('calendar')}>Calendario semanal</button>
          <button className={tab === 'recurring' ? 'tab-button active' : 'tab-button'} onClick={() => setTab('recurring')}>Horario recurrente</button>
        </div>
      </section>
      {tab === 'calendar'
        ? <section className="panel"><ProgramWeeklyCalendar session={session} program={program} /></section>
        : <RecurringScheduleGrid session={session} program={program} />}
    </div>
  )
}

// Semanas reales de UN grupo, con sus sesiones y temas (usa las fechas
// reales del temario, no el patron recurrente). La hora se deriva del
// horario recurrente del grupo para ese dia de semana, cuando existe.
function GroupWeeksView({ session, group }) {
  const { token } = session
  const { items: topics, loading, error } = useList(`/api/groups/${group.id}/topics`, token)
  const { items: scheduleDays } = useList(`/api/groups/${group.id}/schedule-days`, token)

  const weeks = useMemo(() => {
    const dated = topics.filter((t) => t.scheduled_on).slice().sort((a, b) => a.scheduled_on.localeCompare(b.scheduled_on))
    const map = new Map()
    dated.forEach((t) => {
      const weekKey = toISODate(startOfWeek(t.scheduled_on))
      if (!map.has(weekKey)) map.set(weekKey, [])
      map.get(weekKey).push(t)
    })
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [topics])

  function timeFor(topic) {
    const weekday = new Date(`${topic.scheduled_on}T00:00:00Z`).getUTCDay()
    const day = scheduleDays.find((d) => d.weekday === weekday)
    return day ? `${day.start_time.slice(0, 5)}–${day.end_time.slice(0, 5)}` : null
  }

  if (loading) return <p className="muted">Cargando…</p>

  const undated = topics.filter((t) => !t.scheduled_on)

  return (
    <div>
      <ErrorNote message={error} />
      {weeks.length === 0 && undated.length === 0 && (
        <p className="muted">Este grupo todavía no tiene temario. Cárgalo con el Excel completo del programa o crea temas manualmente.</p>
      )}
      {weeks.map(([weekKey, weekTopics], i) => {
        const weekStartDate = new Date(`${weekKey}T00:00:00Z`)
        const weekEndDate = addDays(weekStartDate, 6)
        return (
          <div className="week-block" key={weekKey}>
            <h4>Semana {i + 1} · {formatDayLabel(weekStartDate)} – {formatDayLabel(weekEndDate)}</h4>
            <ul className="session-list">
              {weekTopics.map((t) => (
                <li key={t.id}>
                  <span className="session-date">{formatDayLabel(new Date(`${t.scheduled_on}T00:00:00Z`))}</span>
                  {timeFor(t) && <span className="session-time">{timeFor(t)}</span>}
                  <span className="session-title">{t.title}</span>
                  <StatusPill label={t.status_label} />
                </li>
              ))}
            </ul>
          </div>
        )
      })}
      {undated.length > 0 && (
        <div className="week-block">
          <h4>Sin fecha programada</h4>
          <ul className="session-list">
            {undated.map((t) => (
              <li key={t.id}><span className="session-title">{t.title}</span><StatusPill label={t.status_label} /></li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function GroupHorarioPanel({ session, group, onBack }) {
  const [tab, setTab] = useState('weeks')
  return (
    <div className="admin-wrap">
      <button className="text-button crumb-back" onClick={onBack}>← Volver</button>
      <section className="panel">
        <h3>Horario — {group.name}</h3>
        <div className="tab-row">
          <button className={tab === 'weeks' ? 'tab-button active' : 'tab-button'} onClick={() => setTab('weeks')}>Semanas</button>
          <button className={tab === 'recurring' ? 'tab-button active' : 'tab-button'} onClick={() => setTab('recurring')}>Horario recurrente</button>
        </div>
      </section>
      {tab === 'weeks'
        ? <section className="panel"><GroupWeeksView session={session} group={group} /></section>
        : <GroupSchedulePanel session={session} group={group} />}
    </div>
  )
}

// Un alumno debe estar inscrito en el PROGRAMA antes de poder inscribirse
// en un grupo (regla del SP: student_not_enrolled_in_program). Este modal
// hace los dos pasos de forma transparente: inscribe al programa si hace
// falta (ignora "already_enrolled", que solo significa que ya estaba) y
// luego al grupo, en una sola accion.
export function EnrollStudentModal({ session, group, programId, tenantId, students, onClose, onEnrolled }) {
  const { token } = session
  const [mode, setMode] = useState('existing')
  const [studentId, setStudentId] = useState('')
  const [newPerson, setNewPerson] = useState({ fullName: '', email: '' })
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [invitation, setInvitation] = useState(null)
  const [saving, setSaving] = useState(false)

  // Programa (si hace falta; "already_enrolled" solo significa que ya estaba) y luego el grupo.
  async function enroll(id) {
    try {
      await apiRequest(`/api/programs/${programId}/students`, { method: 'POST', token, body: { studentId: Number(id) } })
    } catch (err) {
      if (err.message !== 'already_enrolled') throw err
    }
    await apiRequest(`/api/groups/${group.id}/students`, { method: 'POST', token, body: { studentId: Number(id) } })
  }

  async function handleEnroll(e) {
    e.preventDefault()
    setError('')
    setSuccess('')
    setInvitation(null)
    setSaving(true)
    try {
      if (mode === 'existing') {
        if (!studentId) return
        await enroll(studentId)
        const enrolled = students.find((s) => String(s.id) === String(studentId))
        setSuccess(`${enrolled ? enrolled.full_name : 'Alumno'} inscrito correctamente.`)
        setStudentId('')
      } else {
        // Persona nueva: se crea como alumno (por invitacion) y se inscribe de una vez.
        const { data } = await apiRequest('/api/users', {
          method: 'POST', token,
          body: { tenantId: tenantId ?? undefined, fullName: newPerson.fullName.trim(), email: newPerson.email.trim(), roleCode: 'student' },
        })
        await enroll(data.userId)
        setSuccess(`${newPerson.fullName.trim()} se creó como alumno y quedó inscrito.`)
        setInvitation({ invitationUrl: data.invitationUrl, email: data.email, fullName: newPerson.fullName.trim(), expiresAt: data.expiresAt, emailSent: data.emailSent, emailTo: data.emailTo })
        setNewPerson({ fullName: '', email: '' })
      }
      onEnrolled?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const canSubmit = mode === 'existing' ? Boolean(studentId) : newPerson.fullName.trim() && newPerson.email.includes('@')
  return (
    <Modal title={`Inscribir alumno — ${group.name}`} onClose={onClose}>
      <div className="enroll-mode" role="radiogroup" aria-label="A quién inscribir">
        <label className={mode === 'existing' ? 'on' : ''}><input type="radio" name="enroll-mode" checked={mode === 'existing'} onChange={() => { setMode('existing'); setError('') }} /> Persona registrada</label>
        <label className={mode === 'new' ? 'on' : ''}><input type="radio" name="enroll-mode" checked={mode === 'new'} onChange={() => { setMode('new'); setError('') }} /> Persona nueva</label>
      </div>
      <form className="admin-form" onSubmit={handleEnroll}>
        {mode === 'existing' ? (
          <>
            <p className="muted small-note full-field">Alumnos, profesores, admins y super admins. Nadie puede cursar un componente que dicta ni uno que se cruce con sus clases.</p>
            <label className="full-field">Persona
              <SearchSelect options={students} value={studentId} onChange={setStudentId} placeholder="Buscar por nombre o correo…" allowEmpty={false} />
            </label>
          </>
        ) : (
          <>
            <p className="muted small-note full-field">Se crea su usuario de alumno y queda inscrito. Te damos su enlace para que cree su contraseña.</p>
            <label>Nombre completo<input value={newPerson.fullName} onChange={(e) => setNewPerson({ ...newPerson, fullName: e.target.value })} required maxLength={150} /></label>
            <label>Correo<input type="email" value={newPerson.email} onChange={(e) => setNewPerson({ ...newPerson, email: e.target.value })} required maxLength={190} /></label>
          </>
        )}
        <ErrorNote message={error} />
        {success && <p className="temp-password-box full-field">{success}</p>}
        {invitation && <div className="full-field"><InvitationLinkBox invitation={invitation} /></div>}
        <button className="primary" disabled={saving || !canSubmit}>{saving ? 'Inscribiendo…' : mode === 'new' ? 'Crear e inscribir' : 'Inscribir'}</button>
      </form>
    </Modal>
  )
}

// Pueden inscribirse como alumnos: alumnos, profesores, admins y super admins
// (nunca en un componente que dictan; eso lo valida el SP).
const PARTICIPANT_ROLE_TAG = { instructor: 'profesor', tenant_admin: 'admin', super_admin: 'super admin' }
// Personas activas que pueden inscribirse en un programa del tenant (los super admins de cualquiera).
export function participantOptions(users, tenantId) {
  return users
    .filter((u) => u.is_active && (u.role_code === 'student' || PARTICIPANT_ROLE_TAG[u.role_code])
      && (u.role_code === 'super_admin' || !tenantId || String(u.tenant_id) === String(tenantId)))
    .map((u) => (PARTICIPANT_ROLE_TAG[u.role_code] ? { ...u, full_name: `${u.full_name} (${PARTICIPANT_ROLE_TAG[u.role_code]})` } : u))
}

function GroupsPanel({ session, component, program, onBack }) {
  const { token } = session
  const { items, error, loading, reload } = useList(`/api/components/${component.id}/groups`, token)
  const { items: instructors } = useList('/api/users?role=instructor', token)
  const { items: allUsers } = useList('/api/users', token)
  const students = useMemo(() => participantOptions(allUsers, program?.tenant_id), [allUsers, program])
  const [form, setForm] = useState({ name: '', instructorId: '' })
  const [formError, setFormError] = useState('')
  const [enrollingGroup, setEnrollingGroup] = useState(null)
  const [scheduleMessage, setScheduleMessage] = useState('')
  const [view, setView] = useState(null)

  async function handleCreate(e) {
    e.preventDefault()
    setFormError('')
    try {
      await apiRequest(`/api/components/${component.id}/groups`, {
        method: 'POST', token, body: { name: form.name, instructorId: form.instructorId ? Number(form.instructorId) : null },
      })
      setForm({ name: '', instructorId: '' })
      reload()
    } catch (err) {
      setFormError(err.message)
    }
  }

  const [change, setChange] = useState(null)

  async function updateInstructor(group, instructorId, details = {}) {
    const next = instructorId ? Number(instructorId) : null
    if (group.instructor_id && next !== group.instructor_id && !details.changeReason) {
      setChange({ group, instructorId: next })
      return
    }
    try {
      await apiRequest(`/api/groups/${group.id}`, {
        method: 'PATCH', token, body: { name: group.name, instructorId: next, ...details },
      })
      setChange(null)
      reload()
    } catch (err) {
      if (details.changeReason) throw err
      setFormError(err.message)
    }
  }

  async function generateSchedule(group) {
    setFormError('')
    setScheduleMessage('')
    try {
      const res = await apiRequest(`/api/groups/${group.id}/generate-schedule`, { method: 'POST', token, body: {} })
      setScheduleMessage(`${group.name}: ${res.data.topics_scheduled} tema(s) programado(s) automáticamente.`)
    } catch (err) {
      setFormError(err.message)
    }
  }

  if (view?.mode === 'schedule') {
    return <GroupHorarioPanel session={session} group={view.group} onBack={() => setView(null)} />
  }
  if (view?.mode === 'topics') {
    return <TopicsPanel session={session} group={view.group} onBack={() => setView(null)} />
  }

  return (
    <div className="admin-wrap">
      <button className="text-button crumb-back" onClick={onBack}>← Volver a programas</button>
      <section className="panel admin-form-panel">
        <h3>Nuevo grupo — {component.name}</h3>
        <p className="muted">Un componente puede dictarse en paralelo por varios grupos: misma malla, instructor y horario propios.</p>
        <form className="admin-form" onSubmit={handleCreate}>
          <label>Nombre<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Grupo A" required /></label>
          <label>Instructor
            <SearchSelect options={instructors} value={form.instructorId} onChange={(id) => setForm({ ...form, instructorId: id })} placeholder="Buscar instructor…" />
          </label>
          <ErrorNote message={formError} />
          <button className="primary">Crear grupo</button>
        </form>
      </section>
      <section className="panel">
        <h3>Grupos de {component.name}</h3>
        <ErrorNote message={error} />
        {scheduleMessage && <p className="temp-password-box">{scheduleMessage}</p>}
        {loading ? <p className="muted">Cargando…</p> : items.length === 0 ? <p className="muted">Este componente todavía no tiene grupos.</p> : (
          <div className="table-fit">
          <table className="admin-table">
            <thead><tr><th>Nombre</th><th>Instructor</th><th>Alumnos</th><th>Inscribir</th><th>Horario</th><th>Calendario</th><th></th></tr></thead>
            <tbody>
              {items.map((g) => (
                <tr key={g.id}>
                  <td>{g.name}</td>
                  <td>
                    <SearchSelect options={instructors} value={g.instructor_id || ''} onChange={(id) => updateInstructor(g, id)} placeholder="Buscar instructor…" />
                  </td>
                  <td>{g.enrolled_students}</td>
                  <td><button className="btn-mini" onClick={() => setEnrollingGroup(g)}>Inscribir</button></td>
                  <td><button className="btn-mini" onClick={() => setView({ mode: 'schedule', group: g })}>Ver horario</button></td>
                  <td><button className="btn-mini" onClick={() => generateSchedule(g)}>Generar fechas</button></td>
                  <td><button className="btn-mini" onClick={() => setView({ mode: 'topics', group: g })}>Ver temario</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
      {change && (
        <InstructorChangeModal
          group={change.group}
          fromName={instructors.find((i) => i.id === change.group.instructor_id)?.full_name || 'el profesor actual'}
          toName={change.instructorId ? instructors.find((i) => i.id === change.instructorId)?.full_name : null}
          onClose={() => setChange(null)}
          onConfirm={(details) => updateInstructor(change.group, change.instructorId, details)}
        />
      )}
      {enrollingGroup && (
        <EnrollStudentModal
          session={session}
          group={enrollingGroup}
          programId={component.program_id}
          tenantId={program?.tenant_id}
          students={students}
          onClose={() => setEnrollingGroup(null)}
          onEnrolled={reload}
        />
      )}
    </div>
  )
}

// Motivo del cambio de profesor de un grupo (queda en el historial y en
// los indicadores: renuncias, reasignaciones...).
function InstructorChangeModal({ group, fromName, toName, onClose, onConfirm }) {
  const [form, setForm] = useState({ changeReason: '', effectiveOn: new Date().toISOString().slice(0, 10), changeNote: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onConfirm(form)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <Modal title={`Cambio de profesor — ${group.name}`} onClose={onClose}>
      <p className="muted">Sale <b>{fromName}</b>{toName ? <> y entra <b>{toName}</b></> : ' y el grupo queda sin profesor'}. El cambio queda en el historial de Inasistencias.</p>
      <form className="admin-form" onSubmit={submit}>
        <label>Motivo
          <select value={form.changeReason} onChange={(e) => setForm({ ...form, changeReason: e.target.value })} required>
            <option value="">Elige el motivo</option>
            {CHANGE_REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
        </label>
        <label>Vigente desde<input type="date" value={form.effectiveOn} onChange={(e) => setForm({ ...form, effectiveOn: e.target.value })} required /></label>
        <label className="full-field">Nota (opcional)<textarea value={form.changeNote} onChange={(e) => setForm({ ...form, changeNote: e.target.value })} maxLength={500} placeholder="Ej.: renunció dos semanas antes de terminar el componente" /></label>
        <ErrorNote message={error} />
        <button className="primary" disabled={busy}>{busy ? 'Guardando…' : 'Confirmar cambio'}</button>
      </form>
    </Modal>
  )
}

export function Modal({ title, onClose, children, wide, full }) {
  useEffect(() => {
    function handleKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={full ? 'modal-panel full' : wide ? 'modal-panel wide' : 'modal-panel'}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">×</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}

// Mismo sandbox que manda el servidor en la cabecera CSP: el HTML del
// material (hecho por una IA, fuera de la plataforma) corre en un origen
// opaco y no puede leer la sesion del usuario.
const MATERIAL_IFRAME_SANDBOX = 'allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads'

function formatBytes(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

// Material de UNA clase: su tema-NN.html y, para instructor/admin, un
// boton para alternar a las respuestas (soluciones/tema-NN.html).
export function MaterialViewer({ session, topic, onClose }) {
  const { token } = session
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [showSolution, setShowSolution] = useState(false)

  useEffect(() => {
    let cancelled = false
    apiRequest(`/api/topics/${topic.id}/material`, { token })
      .then((res) => { if (!cancelled) setData(res.data) })
      .catch((err) => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [topic.id, token])

  const src = data?.available ? (showSolution && data.solutionUrl ? data.solutionUrl : data.url) : null

  return (
    <Modal title={`Material — ${topic.title}`} onClose={onClose} full>
      <ErrorNote message={error} />
      {!data && !error && <p className="muted">Cargando…</p>}
      {data && !data.available && (
        <p className="muted">
          {data.reason === 'no_material'
            ? 'Este componente todavía no tiene material subido.'
            : `El material subido no incluye este tema (falta tema-${pad2(data.position)}.html).`}
        </p>
      )}
      {src && (
        <>
          <div className="material-toolbar">
            {data.solutionUrl && (
              <div className="material-tabs">
                <button type="button" className={showSolution ? 'tab-button' : 'tab-button active'} onClick={() => setShowSolution(false)}>Material</button>
                <button type="button" className={showSolution ? 'tab-button active solution' : 'tab-button'} onClick={() => setShowSolution(true)}>Mostrar respuestas</button>
              </div>
            )}
            <div className="material-links">
              {data.indexUrl && <a className="btn-mini" href={data.indexUrl} target="_blank" rel="noreferrer">Índice del curso</a>}
              <a className="btn-mini" href={src} target="_blank" rel="noreferrer">Abrir en pestaña nueva</a>
            </div>
          </div>
          <iframe key={src} className="material-frame" src={src} title={`Material — ${topic.title}`} sandbox={MATERIAL_IFRAME_SANDBOX} />
        </>
      )}
    </Modal>
  )
}

// Prompt sugerido para generar TODO el material del componente con una IA
// externa, con el temario real y la numeracion que espera la subida.
// Las respuestas del formulario se recuerdan por componente en este navegador.
function MaterialPromptBuilder({ session, componentId, onImported }) {
  const { token } = session
  const storageKey = `material-prompt-options:${componentId}`
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [options, setOptions] = useState(() => {
    try { return { ...DEFAULT_PROMPT_OPTIONS, ...JSON.parse(localStorage.getItem(storageKey) || '{}') } } catch { return DEFAULT_PROMPT_OPTIONS }
  })

  useEffect(() => {
    let cancelled = false
    apiRequest(`/api/components/${componentId}/material-prompt`, { token })
      .then((res) => { if (!cancelled) setData(res.data) })
      .catch((err) => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [componentId, token])

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(options)) } catch { /* sin almacenamiento: solo no se recuerda */ }
  }, [storageKey, options])

  const prompt = useMemo(() => (data && data.topics.length > 0 ? buildMaterialPrompt(data, options) : ''), [data, options])
  const set = (field) => (e) => { setCopied(false); setOptions({ ...options, [field]: e.target.value }) }

  async function copyPrompt(e) {
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      const textarea = e.currentTarget.closest('.material-prompt').querySelector('textarea.material-prompt-output')
      textarea.select()
      document.execCommand('copy')
    }
    setCopied(true)
  }

  if (error) return <ErrorNote message={error} />
  if (!data) return <p className="muted">Cargando temario…</p>
  if (data.topics.length === 0) return <p className="muted">Este componente todavía no tiene temario cargado. Cárgalo primero: el prompt se arma con los temas en orden.</p>

  const setMode = (mode) => { setCopied(false); setOptions({ ...options, mode }) }
  const tenant = data.tenant || {}

  return (
    <div className="material-prompt">
      <div className="tab-row material-mode">
        <button type="button" className={options.mode === 'paste' ? 'tab-button active' : 'tab-button'} onClick={() => setMode('paste')}>Pegar contenido · cualquier IA (recomendado)</button>
        <button type="button" className={options.mode === 'skill' ? 'tab-button active' : 'tab-button'} onClick={() => setMode('skill')}>Skill de Claude</button>
        <button type="button" className={options.mode === 'full' ? 'tab-button active' : 'tab-button'} onClick={() => setMode('full')}>ZIP con HTML completo</button>
      </div>
      {options.mode === 'paste' && (
        <ol className="material-skill-steps">
          <li>Copia el prompt y pégalo en la IA que prefieras (ChatGPT, Gemini, Claude…). No hace falta instalar nada.</li>
          <li>La IA entrega todo el contenido de una vez, en un solo archivo .json. Súbelo con "Subir archivos .json" (o, si la IA lo escribió en el chat, pégalo en el cuadro de abajo y pulsa "Importar").</li>
          <li>La plataforma arma las páginas con el diseño, el logo y el color de {tenant.name || 'tu organización'}. Es la opción más rápida y la que menos tokens gasta.</li>
        </ol>
      )}
      {options.mode === 'skill' && (
        <ol className="material-skill-steps">
          <li>
            Solo si usas Claude y la tienes instalada: <a href="/api/templates/material-skill">descarga la skill <strong>{SKILL_NAME}</strong></a> (Configuración → Capacidades → Skills → Subir skill) y activa la ejecución de código.
          </li>
          <li>Pega el prompt en un chat nuevo de Claude: entregará un único ZIP para "Subir ZIP".</li>
        </ol>
      )}
      {options.mode === 'full' && (
        <p className="muted">
          Para una IA que cree archivos: escribe todo el HTML y el CSS de cada tema y entrega un ZIP para "Subir ZIP". Es la opción más lenta y la que más tokens gasta.
        </p>
      )}
      <p className="brand-note">
        <span className="palette-swatch" style={{ background: data.palette?.primary }}><span style={{ background: data.palette?.accent }} /></span>
        Colores {data.palette?.source === 'component' ? 'propios del componente' : data.palette?.source === 'program' ? 'del programa' : `de la marca de ${tenant.name || 'la organización'}`} y {tenant.logoUrl ? 'logo de ' : 'nombre de '}<strong>{tenant.name || 'la organización'}</strong> aplicados automáticamente.
        {options.mode === 'full' && tenant.logoUrl && <> <a href={tenant.logoUrl} download>Descarga el logo</a> para adjuntarlo a la IA.</>}
      </p>
      <div className="admin-form">
        <label className="full-field">Perfil de los alumnos
          <textarea rows={2} value={options.audience} onChange={set('audience')} placeholder="Ej.: jóvenes de 18 a 25 años, bachillerato terminado, sin experiencia previa en programación" />
        </label>
        <label>Nivel
          <select value={options.level} onChange={set('level')}>
            {MATERIAL_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </label>
        {options.mode === 'full' && (
          <label>Temas por lote
            <select value={options.batchSize} onChange={set('batchSize')}>
              <option value="auto">Automático ({suggestedBatchSize(data.topics)})</option>
              {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        <label>Sector de los ejemplos (opcional)
          <input value={options.sector} onChange={set('sector')} placeholder="Ej.: banca, retail, salud" />
        </label>
        <label>Notas de estilo (opcional)
          <input value={options.brand} onChange={set('brand')} placeholder="Ej.: tono cercano, ejemplos con humor" />
        </label>
        <label className="full-field">Indicaciones adicionales (opcional)
          <textarea rows={2} value={options.extra} onChange={set('extra')} placeholder="Ej.: usar Python 3.12 en los ejemplos; incluir un caso integrador al final" />
        </label>
      </div>
      <div className="material-prompt-head">
        <strong>Prompt sugerido</strong>
        <button type="button" className="primary" onClick={copyPrompt}>{copied ? '¡Copiado!' : 'Copiar prompt'}</button>
      </div>
      <textarea className="material-prompt-output" readOnly rows={12} value={prompt} />
      <p className="muted material-prompt-tip">
        {options.mode === 'paste'
          ? `Prompt de ~${Math.round(prompt.length / 4).toLocaleString('es-PE')} tokens. La IA entrega todos los temas de una vez, en un solo archivo.`
          : options.mode === 'skill'
            ? 'La IA genera todos los temas de una vez y entrega un único ZIP. Súbelo aquí con "Subir ZIP".'
            : 'Con temarios largos, la IA entrega por lotes: escribe "continuar" hasta que entregue el ZIP. Luego súbelo aquí con "Subir ZIP".'}
      </p>
      {options.mode === 'paste' && <MaterialContentImport componentId={componentId} onImported={onImported} />}
    </div>
  )
}

// Pega la respuesta de la IA (JSON de uno o varios temas). Se acumula por
// lotes: cada importacion agrega o reemplaza temas sobre lo ya importado.
function MaterialContentImport({ componentId, onImported }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [report, setReport] = useState(null)

  async function importContent(content) {
    const response = await fetch(`/api/components/${componentId}/material/content`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      if (body.report) setReport(body.report)
      throw new Error(body.message === 'content_empty' && body.details?.length ? body.details.join(' · ') : body.message || 'upload_failed')
    }
    return body.data
  }

  async function handleImport() {
    setError('')
    setReport(null)
    setBusy(true)
    try {
      setReport(await importContent(text))
      setText('')
      onImported?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  // Un archivo .json por lote: se importan de a uno (el servidor acumula)
  // para no superar el limite de tamano por peticion, y se suman los reportes.
  async function handleFiles(event) {
    const files = [...event.target.files]
    event.target.value = ''
    if (!files.length) return
    setError('')
    setReport(null)
    setBusy(true)
    let merged = null
    try {
      for (const file of files) {
        let data
        try {
          data = await importContent(await file.text())
        } catch (err) {
          throw new Error(`${file.name}: ${err.message}`)
        }
        merged = merged
          ? { ...data, imported: [...merged.imported, ...data.imported], rejected: [...merged.rejected, ...data.rejected], warnings: [...merged.warnings, ...data.warnings] }
          : data
        setReport(merged)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      if (merged) onImported?.()
      setBusy(false)
    }
  }

  return (
    <div className="content-import">
      <strong>Importar la respuesta de la IA</strong>
      <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Sube los archivos .json que te dio la IA, o pega aquí el bloque ```json.'} />
      <div className="excel-import-actions">
        <label className="btn-mini logo-upload-label">
          {busy ? 'Importando…' : 'Subir archivos .json'}
          <input type="file" accept=".json,application/json,.txt" multiple onChange={handleFiles} disabled={busy} hidden />
        </label>
        <button type="button" className="primary" disabled={busy || !text.trim()} onClick={handleImport}>{busy ? 'Importando…' : 'Importar texto pegado'}</button>
      </div>
      <ErrorNote message={error} />
      {report && (
        <div className="excel-import-result">
          {report.imported.length > 0 && (
            <p className="temp-password-box">
              Importados: temas {report.imported.join(', ')}. Publicados {report.available.length} de {report.available.length + report.missing.length}
              {report.missing.length > 0 ? `; faltan ${report.missing.join(', ')} (pide "continuar" a la IA).` : '. ¡Material completo!'}
            </p>
          )}
          {report.rejected.length > 0 && (
            <div className="form-error">
              No se importaron (pide a la IA que los corrija):
              <ul className="excel-import-errors">
                {report.rejected.map((r) => <li key={r.numero}>Tema {r.numero}: {r.errors.join('; ')}</li>)}
              </ul>
            </div>
          )}
          {report.warnings.length > 0 && (
            <ul className="excel-import-errors muted">
              {report.warnings.map((w) => <li key={w.numero}>Tema {w.numero}: {w.warnings.join('; ')}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

// Subida/reemplazo del ZIP de material de un componente e inventario de
// que archivo abrira cada tema. Para admins e instructores del componente.
function ComponentMaterialBox({ session, componentId }) {
  const { token } = session
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [uploading, setUploading] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [showPrompt, setShowPrompt] = useState(false)

  useEffect(() => {
    let cancelled = false
    apiRequest(`/api/components/${componentId}/material`, { token })
      .then((res) => { if (!cancelled) setInfo(res.data) })
      .catch((err) => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [componentId, token, reloadKey])

  async function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setNotice('')
    setUploading(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const res = await apiUpload(`/api/components/${componentId}/material`, { token, formData })
      setNotice(`Material subido: ${res.data.topicFileCount} tema(s), ${res.data.solutionFileCount} con respuestas.`)
      setReloadKey((k) => k + 1)
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  async function handleRemove() {
    if (!window.confirm('¿Eliminar el material de este componente? Los alumnos dejarán de verlo.')) return
    setError('')
    setNotice('')
    try {
      await apiRequest(`/api/components/${componentId}/material`, { method: 'DELETE', token })
      setReloadKey((k) => k + 1)
    } catch (err) {
      setError(err.message)
    }
  }

  const material = info?.material

  return (
    <div className="material-box">
      <p className="muted">
        Un solo ZIP por componente, con un HTML por tema (<code>tema-01.html</code>, <code>tema-02.html</code>…) y las respuestas en <code>soluciones/</code>.
        La clase N del temario de cada grupo abre <code>tema-N</code>. Los alumnos nunca reciben las soluciones.
      </p>
      {info?.canManage && <AiMaterialGenerator session={session} componentId={componentId} material={material} onPublished={() => setReloadKey((k) => k + 1)} />}
      <div className="excel-import-actions">
        {info?.canManage && (
          <button type="button" className={showPrompt ? 'btn-mini active' : 'btn-mini'} onClick={() => setShowPrompt((v) => !v)}>
            {showPrompt ? 'Ocultar' : 'Copiar prompt para otra IA'}
          </button>
        )}
        <a className="btn-mini" href="/api/templates/material">Descargar ZIP de ejemplo</a>
        {info?.canManage && (
          <label className="btn-mini logo-upload-label">
            {uploading ? 'Subiendo…' : material ? 'Reemplazar ZIP' : 'Subir ZIP'}
            <input type="file" accept=".zip,application/zip" onChange={handleFile} disabled={uploading} hidden />
          </label>
        )}
        {info?.canManage && material && <button type="button" className="btn-mini btn-mini-danger" onClick={handleRemove}>Eliminar material</button>}
      </div>
      {showPrompt && <MaterialPromptBuilder session={session} componentId={componentId} onImported={() => setReloadKey((k) => k + 1)} />}
      <ErrorNote message={error} />
      {notice && <p className="temp-password-box">{notice}</p>}
      {info && !material && <p className="muted">Todavía no hay material subido.</p>}
      {material && (
        <>
          <p className="material-meta">
            <strong>{material.originalName}</strong> · {formatBytes(material.sizeBytes)} · subido el {String(material.uploadedAt).slice(0, 16)}
            {material.uploadedByName ? ` por ${material.uploadedByName}` : ''}
          </p>
          <ul className="topic-mini-list material-file-list">
            {material.indexUrl && (
              <li><span className="topic-mini-date">Portada</span><span className="material-file">index.html</span><a className="btn-mini" href={material.indexUrl} target="_blank" rel="noreferrer">Ver</a></li>
            )}
            {material.topics.map((t) => (
              <li key={t.position}>
                <span className="topic-mini-date">Tema {t.position}</span>
                <span className="material-file">{t.file}</span>
                <a className="btn-mini" href={t.url} target="_blank" rel="noreferrer">Ver</a>
                {t.solutionUrl ? <a className="btn-mini" href={t.solutionUrl} target="_blank" rel="noreferrer">Respuestas</a> : <span className="muted">sin respuestas</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

// Muestra el temario ya cargado de un grupo, de solo lectura: para que al
// editar un componente se vea de una si el import trajo lo que debia.
function ComponentGroupTopics({ session, group }) {
  const { token } = session
  const { items, loading } = useList(`/api/groups/${group.id}/topics`, token)
  return (
    <div className="component-detail-group">
      <h4>{group.name}{group.instructor_name ? ` · ${group.instructor_name}` : ' · sin instructor'}</h4>
      {loading ? <p className="muted">Cargando…</p> : items.length === 0 ? <p className="muted">Sin temario cargado.</p> : (
        <ul className="topic-mini-list">
          {items.map((t) => (
            <li key={t.id}>
              <span className="topic-mini-date">{t.scheduled_on || 'sin fecha'}</span> {t.title} <StatusPill label={t.status_label} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// Paleta del programa: principal + acento. value = { primary, accent };
// ambos null = hereda (el programa usa la marca del tenant; el componente,
// la del programa). `inherited` es la paleta que se usaria al heredar.
function PaletteField({ value, onChange, inherited, inheritLabel }) {
  const isInherit = !value.primary
  const effective = isInherit ? inherited : { primary: value.primary, accent: value.accent || inherited.accent || DEFAULT_ACCENT }
  const options = [
    { key: 'inherit', name: inheritLabel, primary: inherited.primary, accent: inherited.accent, pick: { primary: null, accent: null } },
    ...PALETTE_PRESETS.map((pr) => ({ key: pr.name, name: pr.name, primary: pr.primary, accent: pr.accent, pick: { primary: pr.primary, accent: pr.accent } })),
  ]
  const selectedKey = isInherit ? 'inherit'
    : PALETTE_PRESETS.find((pr) => pr.primary === value.primary && pr.accent === (value.accent || ''))?.name || 'custom'

  return (
    <div className="palette-field">
      <div className="palette-options" role="radiogroup" aria-label="Combinación de colores">
        {options.map((o) => (
          <button
            key={o.key} type="button" role="radio" aria-checked={selectedKey === o.key}
            className={selectedKey === o.key ? 'palette-option selected' : 'palette-option'}
            onClick={() => onChange(o.pick)}
          >
            <span className="palette-swatch" style={{ background: o.primary }}><span style={{ background: o.accent }} /></span>
            {o.name}
          </button>
        ))}
        <span className={selectedKey === 'custom' ? 'palette-option palette-custom selected' : 'palette-option palette-custom'}>
          <label title="Color principal">
            <input type="color" value={effective.primary} onChange={(e) => onChange({ primary: e.target.value, accent: value.accent || effective.accent })} aria-label="Color principal" />
          </label>
          <label title="Color de acento">
            <input type="color" value={effective.accent} onChange={(e) => onChange({ primary: value.primary || effective.primary, accent: e.target.value })} aria-label="Color de acento" />
          </label>
          Propios
        </span>
      </div>
      <div className="palette-preview" style={{ '--p': effective.primary, '--a': effective.accent, '--on-p': readableTextOn(effective.primary), '--on-a': readableTextOn(effective.accent) }} aria-hidden="true">
        <span className="palette-preview-tag">Tema 1 de 8</span>
        <strong>Así se verá el material</strong>
        <span className="palette-preview-btn">Preinscríbete</span>
      </div>
    </div>
  )
}

// Guarda la paleta de un programa o componente (POST /api/{entity}/:id/colors).
function PaletteEditor({ session, entity, id, initial, inherited, inheritLabel, onSaved }) {
  const { token } = session
  const [value, setValue] = useState({ primary: initial.primary || null, accent: initial.accent || null })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  async function save() {
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      await apiRequest(`/api/${entity}/${id}/colors`, { method: 'POST', token, body: { colorPrimary: value.primary, colorAccent: value.primary ? value.accent : null } })
      setSaved(true)
      onSaved?.(value)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="palette-editor">
      <PaletteField value={value} onChange={(v) => { setSaved(false); setValue(v) }} inherited={inherited} inheritLabel={inheritLabel} />
      <ErrorNote message={error} />
      <div className="excel-import-actions">
        <button type="button" className="primary" disabled={saving} onClick={save}>{saving ? 'Guardando…' : 'Guardar colores'}</button>
        {saved && <span className="saved-note">✓ Colores guardados</span>}
      </div>
    </div>
  )
}

// Paleta del programa (o la marca del tenant) que heredan sus componentes.
function programPalette(program) {
  return resolvePalette({ program: { primary: program.color_primary, accent: program.color_accent }, tenantBrand: program.tenant_brand_color })
}

function ComponentEditModal({ session, component, program, onClose, onSaved }) {
  const { token } = session
  const [form, setForm] = useState({ name: component.name, description: component.description || '', sortOrder: component.sort_order ?? 0 })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const { items: groups, loading: groupsLoading } = useList(`/api/components/${component.id}/groups`, token)

  async function handleSave(e) {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      await apiRequest(`/api/components/${component.id}`, { method: 'PATCH', token, body: form })
      onSaved?.()
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={`Editar componente — ${component.name}`} onClose={onClose} wide>
      <form className="admin-form" onSubmit={handleSave}>
        <label>Nombre<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
        <label>Orden<input type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} /></label>
        <label className="full-field">Descripción<textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        <ErrorNote message={error} />
        <button className="primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar cambios'}</button>
      </form>
      <hr className="modal-divider" />
      <h4 className="modal-subhead">Colores del componente</h4>
      <p className="muted small-note">Se aplican a su material y a los prompts. Por defecto usa los colores del programa.</p>
      <PaletteEditor
        session={session} entity="components" id={component.id}
        initial={{ primary: component.color_primary, accent: component.color_accent }}
        inherited={programPalette(program)} inheritLabel="Los del programa" onSaved={onSaved}
      />
      <hr className="modal-divider" />
      <h4 className="modal-subhead">Material del temario</h4>
      <ComponentMaterialBox session={session} componentId={component.id} />
      <hr className="modal-divider" />
      <h4 className="modal-subhead">Temario cargado</h4>
      {groupsLoading ? <p className="muted">Cargando…</p> : groups.length === 0 ? <p className="muted">Este componente todavía no tiene grupos.</p> : (
        groups.map((g) => <ComponentGroupTopics key={g.id} session={session} group={g} />)
      )}
    </Modal>
  )
}

const EMPTY_COMPONENT_FORM = { name: '', description: '', sortOrder: 0 }

// Cuantos temas del componente ya tienen material ("8 de 13") con una barra
// de avance: verde completo, ambar parcial, gris sin material.
function MaterialCoverage({ done, total, hasMaterial }) {
  if (!total) return <span className="muted">—</span>
  if (!hasMaterial) return <span className="coverage coverage-none">Sin material</span>
  const pct = Math.round((done / total) * 100)
  const level = done >= total ? 'complete' : 'partial'
  return (
    <span className={`coverage coverage-${level}`} title={`${done} de ${total} temas tienen material (${pct}%)`}>
      <span className="coverage-text">{done} de {total}</span>
      <span className="coverage-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
    </span>
  )
}

function ComponentsPanel({ session, program, onBack }) {
  const { token } = session
  const { items, error, loading, reload } = useList(`/api/programs/${program.id}/components`, token)
  const [form, setForm] = useState(EMPTY_COMPONENT_FORM)
  const [formError, setFormError] = useState('')
  const [editingComponent, setEditingComponent] = useState(null)
  const [materialComponent, setMaterialComponent] = useState(null)
  const [selectedComponent, setSelectedComponent] = useState(null)
  const [showSchedule, setShowSchedule] = useState(false)

  async function handleCreate(e) {
    e.preventDefault()
    setFormError('')
    try {
      await apiRequest(`/api/programs/${program.id}/components`, { method: 'POST', token, body: form })
      setForm(EMPTY_COMPONENT_FORM)
      reload()
    } catch (err) {
      setFormError(err.message)
    }
  }

  if (showSchedule) {
    return <ProgramSchedulePanel session={session} program={program} onBack={() => setShowSchedule(false)} />
  }
  if (selectedComponent) {
    return <GroupsPanel session={session} component={selectedComponent} program={program} onBack={() => setSelectedComponent(null)} />
  }

  return (
    <div className="admin-wrap">
      <div className="crumb-back-row">
        <button className="text-button crumb-back" onClick={onBack}>← Volver a programas</button>
        <button className="btn-mini" onClick={() => setShowSchedule(true)}>Horario semanal del programa</button>
      </div>
      <section className="panel admin-form-panel">
        <h3>Cargar la estructura completa del programa (recomendado)</h3>
        <p className="muted">Un solo Excel con componentes, temario, horario real (fecha y hora de cada clase) y feriados del tenant. Este es el formato estándar para subir un programa completo de una vez; sirve para 6, 8, 10 semanas, etc.</p>
        <FullProgramImportBox session={session} program={program} onImported={reload} />
      </section>
      <section className="panel admin-form-panel">
        <h3>Corregir el temario por Excel</h3>
        <p className="muted">Exporta el temario actual, corrige los títulos o el alcance de los temas y vuelve a cargarlo. Cada corrección se aplica al tema en todos los grupos del componente; no crea ni borra temas ni cambia fechas.</p>
        <TemarioExcelBox session={session} program={program} />
      </section>
      <section className="panel admin-form-panel">
        <h3>Nuevo componente — {program.name}</h3>
        <form className="admin-form" onSubmit={handleCreate}>
          <label>Nombre<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
          <label className="full-field">Descripción<textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <label>Orden<input type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} /></label>
          <ErrorNote message={formError} />
          <button className="primary">Crear componente</button>
        </form>
      </section>
      <section className="panel admin-form-panel">
        <h3>Carga masiva de componentes (solo componentes, sin temario)</h3>
        <p className="muted">Varios componentes de {program.name} en un solo Excel. Cada uno crea automáticamente su "Grupo A"; el instructor es opcional.</p>
        <ExcelImportBox session={session} templateUrl="/api/templates/components" importUrl={`/api/programs/${program.id}/components/import`} onImported={reload} />
      </section>
      <section className="panel">
        <h3>Componentes</h3>
        <ErrorNote message={error} />
        {loading ? <p className="muted">Cargando…</p> : (
          <div className="table-fit">
          <table className="admin-table">
            <thead><tr><th>Nombre</th><th>Descripción</th><th>Estado</th><th>Grupos</th><th>Temas</th><th>Material</th><th></th></tr></thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id}>
                  <td>
                    <span className="name-with-swatch">
                      <span className="palette-dot" style={{ background: c.color_primary || programPalette(program).primary }} title={c.color_primary ? 'Colores propios' : 'Colores del programa'} />
                      {c.name}
                    </span>
                  </td>
                  <td className="cell-truncate" title={c.description || ''}>{c.description || '—'}</td>
                  <td><StatusPill label={c.status_label} /></td>
                  <td>{c.group_count}</td>
                  <td>{Number(c.topic_count) || '—'}</td>
                  <td><MaterialCoverage done={Number(c.material_topic_count)} total={Number(c.topic_count)} hasMaterial={Boolean(c.has_material)} /></td>
                  <td className="row-actions">
                    <button className="btn-mini" onClick={() => setEditingComponent(c)}>Editar</button>
                    <button className="btn-mini" onClick={() => setMaterialComponent(c)}>Material</button>
                    <button className="btn-mini" onClick={() => setSelectedComponent(c)}>Ver grupos</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
      {editingComponent && (
        <ComponentEditModal
          session={session}
          program={program}
          component={editingComponent}
          onClose={() => { setEditingComponent(null); reload() }}
          onSaved={reload}
        />
      )}
      {materialComponent && (
        <Modal title={`Material — ${materialComponent.name}`} onClose={() => { setMaterialComponent(null); reload() }} wide>
          <ComponentMaterialBox session={session} componentId={materialComponent.id} />
        </Modal>
      )}
    </div>
  )
}

function slugify(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100)
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    window.prompt('Copia este texto:', text)
    return false
  }
}

// Prompt sugerido para disenar el banner del programa en Claude, con los
// datos y la marca del tenant (ver src/bannerPrompt.js).
function BannerPromptBuilder({ session, program, tagline, audience }) {
  const { token } = session
  const { items: components } = useList(`/api/programs/${program.id}/components`, token)
  const [options, setOptions] = useState(DEFAULT_BANNER_OPTIONS)
  const [copied, setCopied] = useState(false)
  const logoUrl = program.tenant_logo_path ? `/uploads/${program.tenant_logo_path}` : null
  const prompt = buildBannerPrompt({ program, componentNames: components.map((c) => c.name), tagline, audience, hasLogo: Boolean(logoUrl) }, options)

  return (
    <div className="material-prompt">
      <ol className="material-skill-steps">
        <li>{logoUrl ? <>Descarga el <a href={logoUrl} download>logo de {program.tenant_name}</a> para adjuntarlo en Claude.</> : 'El tenant no tiene logo cargado: el prompt pedirá dejar su espacio libre.'}</li>
        <li>Copia el prompt, pégalo en Claude junto con el logo y descarga el PNG que te entregue.</li>
        <li>Súbelo aquí con "Subir banner".</li>
      </ol>
      <div className="admin-form">
        <label>Estilo
          <select value={options.style} onChange={(e) => { setCopied(false); setOptions({ ...options, style: e.target.value }) }}>
            {BANNER_STYLES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="full-field">Indicaciones adicionales (opcional)
          <input value={options.extra} onChange={(e) => { setCopied(false); setOptions({ ...options, extra: e.target.value }) }} placeholder="Ej.: incluir un ícono de nube; fondo oscuro" />
        </label>
      </div>
      <div className="material-prompt-head">
        <strong>Prompt para el banner</strong>
        <button type="button" className="primary" onClick={async () => setCopied(await copyText(prompt))}>{copied ? '¡Copiado!' : 'Copiar prompt'}</button>
      </div>
      <textarea className="material-prompt-output" readOnly rows={12} value={prompt} />
    </div>
  )
}

// Web publica de un programa: link propio, textos, banner y estado de
// publicacion/inscripciones.
function ProgramPublicModal({ session, program, onClose, onSaved }) {
  const { token } = session
  const [form, setForm] = useState({
    publicSlug: program.public_slug || slugify(`${program.name} ${program.cohort || ''}`),
    isPublic: Boolean(program.is_public),
    enrollmentOpen: program.enrollment_open === undefined ? true : Boolean(program.enrollment_open),
    tagline: program.public_tagline || '',
    audience: program.public_audience || '',
  })
  const [saved, setSaved] = useState({ slug: program.public_slug, isPublic: Boolean(program.is_public) })
  const [bannerUrl, setBannerUrl] = useState(program.banner_path ? `/uploads/${program.banner_path}` : null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [showPrompt, setShowPrompt] = useState(false)

  const publicUrl = saved.slug && program.tenant_slug ? `${window.location.origin}/p/${program.tenant_slug}/${saved.slug}` : null

  async function handleSave(e) {
    e.preventDefault()
    setError('')
    setNotice('')
    setSaving(true)
    try {
      await apiRequest(`/api/programs/${program.id}/public`, { method: 'POST', token, body: form })
      setSaved({ slug: form.publicSlug, isPublic: form.isPublic })
      setNotice(form.isPublic ? 'Guardado. La web pública está publicada.' : 'Guardado. La web pública NO está publicada todavía.')
      onSaved?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleBanner(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setUploading(true)
    try {
      const formData = new FormData()
      formData.append('image', file)
      const res = await apiUpload(`/api/programs/${program.id}/banner`, { token, formData })
      setBannerUrl(res.bannerUrl)
      onSaved?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  return (
    <Modal title={`Web pública — ${program.name}`} onClose={onClose} wide>
      {publicUrl && (
        <div className="public-link-box">
          <span className={saved.isPublic ? 'pill pill-ok' : 'pill pill-inactive'}>{saved.isPublic ? 'Publicada' : 'No publicada'}</span>
          <code>{publicUrl}</code>
          <button type="button" className="btn-mini" onClick={() => copyText(publicUrl)}>Copiar link</button>
          <a className="btn-mini" href={publicUrl} target="_blank" rel="noreferrer">Abrir</a>
          <a className="btn-mini" href={`${publicUrl}/inscripcion`} target="_blank" rel="noreferrer">Formulario</a>
        </div>
      )}
      <form className="admin-form" onSubmit={handleSave}>
        <label className="full-field">Link público (solo minúsculas, números y guiones)
          <div className="slug-input">
            <span>/p/{program.tenant_slug}/</span>
            <input value={form.publicSlug} onChange={(e) => setForm({ ...form, publicSlug: slugify(e.target.value) })} placeholder="full-stack-2026" />
          </div>
        </label>
        <label className="full-field">Frase principal
          <input value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} maxLength={255} placeholder="Ej.: Conviértete en desarrollador full-stack en 8 meses" />
        </label>
        <label className="full-field">Público objetivo
          <textarea rows={3} value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })} placeholder="Ej.: Egresados de carreras técnicas que quieren trabajar en desarrollo de software. No se requiere experiencia previa." />
        </label>
        <label className="checkbox-field"><input type="checkbox" checked={form.isPublic} onChange={(e) => setForm({ ...form, isPublic: e.target.checked })} /> Publicar la web del programa</label>
        <label className="checkbox-field"><input type="checkbox" checked={form.enrollmentOpen} onChange={(e) => setForm({ ...form, enrollmentOpen: e.target.checked })} /> Inscripciones abiertas</label>
        <ErrorNote message={error} />
        {notice && <p className="temp-password-box full-field">{notice}</p>}
        <button className="primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>
      </form>
      <p className="muted small-note">La web muestra además la descripción, fechas y modalidad del programa, su temario y sus instructores (con el perfil público que cargues en Usuarios).</p>

      <hr className="modal-divider" />
      <h4 className="modal-subhead">Banner</h4>
      <p className="muted small-note">PNG, JPG o WEBP de 1600×840 px (máx. 5 MB). Es la portada de la web y la imagen al compartir el link en redes.</p>
      {bannerUrl && <img className="banner-preview" src={bannerUrl} alt="Banner del programa" />}
      <div className="excel-import-actions">
        <label className="btn-mini logo-upload-label">
          {uploading ? 'Subiendo…' : bannerUrl ? 'Cambiar banner' : 'Subir banner'}
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleBanner} disabled={uploading} hidden />
        </label>
        <button type="button" className={showPrompt ? 'btn-mini active' : 'btn-mini'} onClick={() => setShowPrompt((v) => !v)}>
          {showPrompt ? 'Ocultar prompt' : 'Generar prompt para el banner'}
        </button>
      </div>
      {showPrompt && <BannerPromptBuilder session={session} program={program} tagline={form.tagline} audience={form.audience} />}
    </Modal>
  )
}

// Preinscripciones recibidas por las webs publicas. Confirmar crea la
// cuenta del alumno (o reutiliza la suya) y lo inscribe en el programa.
export function PreEnrollmentsPanel({ session }) {
  const { token } = session
  const { items: programs } = useList('/api/programs', token)
  const [programId, setProgramId] = useState('')
  const [status, setStatus] = useState('pending')
  const query = new URLSearchParams({ ...(programId ? { programId } : {}), ...(status ? { status } : {}) }).toString()
  const { items, error, loading, reload } = useList(`/api/pre-enrollments?${query}`, token)
  const [actionError, setActionError] = useState('')
  const [result, setResult] = useState(null)
  const [busyId, setBusyId] = useState(null)

  async function resolve(row, action) {
    const comments = action === 'reject' ? window.prompt(`Motivo del rechazo de ${row.full_name} (opcional):`, '') : ''
    if (comments === null) return
    if (action === 'confirm' && !window.confirm(`¿Confirmar a ${row.full_name}? Se creará su cuenta de alumno (si no la tiene) y quedará inscrito en ${row.program_name}.`)) return
    setActionError('')
    setResult(null)
    setBusyId(row.id)
    try {
      const res = await apiRequest(`/api/pre-enrollments/${row.id}/resolve`, { method: 'POST', token, body: { action, comments } })
      if (action === 'confirm') setResult({ ...res.data, fullName: row.full_name, programName: row.program_name })
      reload()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="admin-wrap">
      <section className="panel">
        <h3>Preinscripciones</h3>
        <p className="muted">Llegan desde la web pública de cada programa. Al confirmar se crea la cuenta del alumno con una contraseña temporal y queda inscrito en el programa; después asígnalo a un grupo desde Programas.</p>
        <div className="filter-row">
          <label>Programa
            <select value={programId} onChange={(e) => setProgramId(e.target.value)}>
              <option value="">Todos</option>
              {programs.map((p) => <option key={p.id} value={p.id}>{p.name}{p.cohort ? ` · ${p.cohort}` : ''}</option>)}
            </select>
          </label>
          <label>Estado
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="pending">Pendientes</option>
              <option value="confirmed">Confirmadas</option>
              <option value="rejected">Rechazadas</option>
              <option value="">Todas</option>
            </select>
          </label>
        </div>
        <ErrorNote message={error || actionError} />
        {result && (
          <div className="temp-password-box">
            <strong>{result.fullName}</strong> quedó inscrito en {result.programName}.{' '}
            {result.accountCreated
              ? <>Se creó su cuenta. Comparte su enlace de invitación para que cree su contraseña:</>
              : <>Ya tenía cuenta de alumno ({result.email}), así que mantiene su contraseña.</>}
            {result.accountCreated && result.invitationUrl && (
              <InvitationLinkBox invitation={{ invitationUrl: result.invitationUrl, email: result.email, fullName: result.fullName, expiresAt: result.invitationExpiresAt, emailSent: result.emailSent, emailTo: result.email }} />
            )}
          </div>
        )}
        {loading ? <p className="muted">Cargando…</p> : items.length === 0 ? <p className="muted">No hay preinscripciones con estos filtros.</p> : (
          <div className="table-fit">
          <table className="admin-table">
            <thead><tr><th>Fecha</th><th>Persona</th><th>Contacto</th><th>Documento</th><th>Programa</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id}>
                  <td>{String(r.created_at).slice(0, 16)}</td>
                  <td><strong>{r.full_name}</strong><br /><span className="muted">{r.country}</span></td>
                  <td>{r.email}<br />{r.phone}{r.corporate_email && <><br /><span className="muted">{r.corporate_email}</span></>}</td>
                  <td>{r.document_type_label}<br />{r.document_number}</td>
                  <td>{r.program_name}</td>
                  <td>
                    <StatusPill label={r.status_label} />
                    {r.status_code === 'pending' && Boolean(r.email_has_account) && <div className="muted small-note">Ese email ya tiene cuenta</div>}
                    {r.admin_comments && <div className="muted small-note">{r.admin_comments}</div>}
                  </td>
                  <td className="row-actions">
                    {r.status_code === 'pending' && (
                      <>
                        <button className="btn-mini" disabled={busyId === r.id} onClick={() => resolve(r, 'confirm')}>Confirmar</button>
                        <button className="btn-mini btn-mini-danger" disabled={busyId === r.id} onClick={() => resolve(r, 'reject')}>Rechazar</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
    </div>
  )
}

// Datos del programa (nombre, cohorte, descripcion, modalidad y fechas).
// Cambiar las fechas no mueve los temas: se reprograman en Horarios.
function ProgramEditModal({ session, program, modalities, onClose, onSaved }) {
  const { token } = session
  const day = (v) => (v ? String(v).slice(0, 10) : '')
  const [form, setForm] = useState({
    name: program.name || '', cohort: program.cohort || '', description: program.description || '',
    modalityCode: program.modality_code || '', startsOn: day(program.starts_on), endsOn: day(program.ends_on),
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const datesChanged = form.startsOn !== day(program.starts_on) || form.endsOn !== day(program.ends_on)
  const badRange = form.startsOn && form.endsOn && form.startsOn > form.endsOn

  async function save(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      await apiRequest(`/api/programs/${program.id}`, { method: 'PATCH', token, body: form })
      onSaved()
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={`Editar programa — ${program.name}`} onClose={onClose}>
      <form className="admin-form program-edit-form" onSubmit={save}>
        {program.tenant_name && <p className="muted full-field">Tenant: <strong>{program.tenant_name}</strong></p>}
        <label>Nombre<input value={form.name} onChange={set('name')} required maxLength={180} /></label>
        <label>Cohorte<input value={form.cohort} onChange={set('cohort')} required maxLength={80} /></label>
        <label className="full-field">Descripción<textarea rows={3} value={form.description} onChange={set('description')} /></label>
        <label>Modalidad
          <select value={form.modalityCode} onChange={set('modalityCode')}>
            <option value="">Sin definir</option>
            {modalities.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}
          </select>
        </label>
        <label>Inicio<input type="date" value={form.startsOn} onChange={set('startsOn')} /></label>
        <label>Fin<input type="date" value={form.endsOn} onChange={set('endsOn')} min={form.startsOn || undefined} /></label>
        {badRange && <p className="form-error full-field">La fecha de inicio no puede ser posterior a la de fin.</p>}
        {datesChanged && !badRange && <p className="muted small-note full-field">Cambiar las fechas no mueve las clases ya programadas. Para reprogramarlas desde el nuevo inicio, usa Horarios → “Generar horarios y fechas”.</p>}
        <ErrorNote message={error} />
        <div className="full-field row-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
          <button className="primary" disabled={saving || badRange}>{saving ? 'Guardando…' : 'Guardar cambios'}</button>
        </div>
      </form>
    </Modal>
  )
}

export function ProgramsPanel({ session }) {
  const { token, profile } = session
  const isSuperAdmin = profile.roleCode === 'super_admin'
  const { items, error, loading, reload } = useList('/api/programs', token)
  const { items: tenants } = useList(isSuperAdmin ? '/api/tenants' : '', token)
  const modalities = useCatalog('CLASS_MODALITY', token)
  const programStatuses = useCatalog('PROGRAM_STATUS', token)
  const [form, setForm] = useState({ tenantId: '', name: '', description: '', cohort: '', modalityCode: '', startsOn: '', endsOn: '' })
  const [palette, setPalette] = useState({ primary: null, accent: null })
  const [formError, setFormError] = useState('')
  const [selectedProgram, setSelectedProgram] = useState(null)
  const [publicProgram, setPublicProgram] = useState(null)
  const [colorsProgram, setColorsProgram] = useState(null)
  const [editProgram, setEditProgram] = useState(null)
  // Marca del tenant del programa nuevo: es lo que se hereda si no se elige paleta.
  const newProgramTenantBrand = isSuperAdmin
    ? tenants.find((t) => String(t.id) === String(form.tenantId))?.brand_color
    : profile.tenantBrandColor

  async function handleCreate(e) {
    e.preventDefault()
    setFormError('')
    try {
      await apiRequest('/api/programs', {
        method: 'POST', token,
        body: {
          ...form, tenantId: isSuperAdmin ? (form.tenantId ? Number(form.tenantId) : null) : undefined,
          colorPrimary: palette.primary, colorAccent: palette.primary ? palette.accent : null,
        },
      })
      setForm({ tenantId: '', name: '', description: '', cohort: '', modalityCode: '', startsOn: '', endsOn: '' })
      setPalette({ primary: null, accent: null })
      reload()
    } catch (err) {
      setFormError(err.message)
    }
  }

  async function changeStatus(program, statusCode) {
    if (!statusCode) return
    try {
      await apiRequest(`/api/programs/${program.id}/status`, { method: 'POST', token, body: { statusCode } })
      reload()
    } catch (err) {
      setFormError(err.message)
    }
  }

  if (selectedProgram) {
    return <ComponentsPanel session={session} program={selectedProgram} onBack={() => setSelectedProgram(null)} />
  }

  return (
    <div className="admin-wrap">
      <section className="panel admin-form-panel">
        <h3>Nuevo programa</h3>
        <form className="admin-form" onSubmit={handleCreate}>
          {isSuperAdmin && (
            <label>Tenant
              <select value={form.tenantId} onChange={(e) => setForm({ ...form, tenantId: e.target.value })} required>
                <option value="">Selecciona…</option>
                {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          )}
          <label>Nombre<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
          <label>Cohorte<input value={form.cohort} onChange={(e) => setForm({ ...form, cohort: e.target.value })} placeholder="2026-1" required /></label>
          <label className="full-field">Descripción<textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <label>Modalidad
            <select value={form.modalityCode} onChange={(e) => setForm({ ...form, modalityCode: e.target.value })}>
              <option value="">Sin definir</option>
              {modalities.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}
            </select>
          </label>
          <label>Inicio<input type="date" value={form.startsOn} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} /></label>
          <label>Fin<input type="date" value={form.endsOn} onChange={(e) => setForm({ ...form, endsOn: e.target.value })} /></label>
          <div className="full-field palette-form-field">
            <span className="field-label">Colores del programa</span>
            <span className="muted small-note">Se aplican a su web pública, al material y a los prompts. Cada componente puede tener los suyos.</span>
            <PaletteField
              value={palette} onChange={setPalette}
              inherited={resolvePalette({ tenantBrand: newProgramTenantBrand })} inheritLabel="Marca del tenant"
            />
          </div>
          <ErrorNote message={formError} />
          <button className="primary">Crear programa</button>
        </form>
      </section>
      <section className="panel admin-form-panel">
        <h3>Carga masiva</h3>
        <p className="muted">Varios cursos en un solo Excel.{isSuperAdmin ? ' Indica el tenant por su slug en cada fila.' : ''}</p>
        <ExcelImportBox session={session} templateUrl="/api/templates/programs" importUrl="/api/programs/import" onImported={reload} />
      </section>
      <section className="panel">
        <h3>Programas{isSuperAdmin ? ' (todos los tenants)' : ''}</h3>
        <ErrorNote message={error} />
        {loading ? <p className="muted">Cargando…</p> : (
          <div className="table-fit">
          <table className="admin-table">
            <thead><tr><th>Nombre</th><th>Cohorte</th><th>Estado</th><th>Fechas</th><th>Web pública</th><th></th></tr></thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}{isSuperAdmin && p.tenant_name && <small className="muted program-tenant">{p.tenant_name}</small>}</td>
                  <td>{p.cohort}</td>
                  <td>
                    <select value={p.status_code} onChange={(e) => changeStatus(p, e.target.value)}>
                      {programStatuses.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
                    </select>
                  </td>
                  <td>{p.starts_on || '—'} → {p.ends_on || '—'}</td>
                  <td>
                    {p.is_public ? <span className="pill pill-ok">Publicada</span> : <span className="muted">No publicada</span>}
                    {Number(p.pending_pre_enrollments) > 0 && <span className="pill pill-warn">{p.pending_pre_enrollments} por confirmar</span>}
                  </td>
                  <td className="row-actions">
                    <button className="btn-mini" onClick={() => setEditProgram(p)}>Editar</button>
                    <button className="btn-mini" onClick={() => setSelectedProgram(p)}>Ver componentes</button>
                    <button className="btn-mini" onClick={() => setPublicProgram(p)}>Web pública</button>
                    <button className="btn-mini btn-with-swatch" onClick={() => setColorsProgram(p)}>
                      <span className="palette-dot" style={{ background: programPalette(p).primary }} />Colores
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
      {editProgram &&<ProgramEditModal session={session} program={editProgram} modalities={modalities} onClose={() => setEditProgram(null)} onSaved={reload} />}
      {publicProgram && <ProgramPublicModal session={session} program={publicProgram} onClose={() => setPublicProgram(null)} onSaved={reload} />}
      {colorsProgram && (
        <Modal title={`Colores — ${colorsProgram.name}`} onClose={() => setColorsProgram(null)}>
          <p className="muted small-note">Se aplican a la web pública del programa, al material que arma la plataforma y a los prompts de material y banner. Los componentes con colores propios los mantienen.</p>
          <PaletteEditor
            session={session} entity="programs" id={colorsProgram.id}
            initial={{ primary: colorsProgram.color_primary, accent: colorsProgram.color_accent }}
            inherited={resolvePalette({ tenantBrand: colorsProgram.tenant_brand_color })} inheritLabel="Marca del tenant"
            onSaved={reload}
          />
        </Modal>
      )}
    </div>
  )
}

// ===================================================================
// Evidencia de un aviso de inasistencia: una imagen adjunta (foto del
// certificado, captura...). Es privada: se ve con el token, nunca por URL.
const EVIDENCE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const EVIDENCE_MAX_BYTES = 5 * 1024 * 1024

export function hasEvidenceImage(request) {
  return typeof request?.evidence_url === 'string' && request.evidence_url.startsWith('leave-evidence/')
}

// Con imagen viaja como multipart; sin ella, JSON como siempre.
export function postLeaveRequest(token, fields, file) {
  if (!file) return apiRequest('/api/leave-requests', { method: 'POST', token, body: fields })
  const formData = new FormData()
  Object.entries(fields).forEach(([key, value]) => {
    if (value !== null && value !== undefined && value !== '') formData.append(key, value)
  })
  formData.append('evidence', file)
  return apiUpload('/api/leave-requests', { token, formData })
}

export function EvidencePicker({ file, onChange, label = 'Evidencia (imagen, opcional)' }) {
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!file) { setPreview(''); return undefined }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function pick(e) {
    const chosen = e.target.files?.[0]
    e.target.value = ''
    if (!chosen) return
    if (!EVIDENCE_TYPES.includes(chosen.type)) { setError('invalid_file_type'); return }
    if (chosen.size > EVIDENCE_MAX_BYTES) { setError('image_too_large'); return }
    setError('')
    onChange(chosen)
  }

  return (
    <div className="evidence-picker">
      <span className="evidence-title">{label}</span>
      {file ? (
        <div className="evidence-chosen">
          {preview && <img src={preview} alt="Vista previa de la evidencia" />}
          <div>
            <strong title={file.name}>{file.name}</strong>
            <span className="muted">{Math.max(1, Math.round(file.size / 1024))} KB</span>
            <button type="button" className="btn-mini" onClick={() => onChange(null)}>Quitar</button>
          </div>
        </div>
      ) : (
        <label className="evidence-drop">
          <ImagePlus size={18} aria-hidden="true" />
          <span>Adjuntar foto o captura</span>
          <small>PNG, JPG o WEBP · máx. 5 MB</small>
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pick} className="sr-only" />
        </label>
      )}
      <ErrorNote message={error} />
    </div>
  )
}

export function EvidenceButton({ token, requestId, label = 'Ver evidencia' }) {
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return undefined
    let objectUrl = ''
    let cancelled = false
    setError('')
    apiBlob(`/api/leave-requests/${requestId}/evidence`, { token })
      .then((blob) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      .catch((err) => { if (!cancelled) setError(err.message) })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      setUrl('')
    }
  }, [open, requestId, token])

  return (
    <>
      <button type="button" className="btn-mini evidence-btn" onClick={() => setOpen(true)}><Paperclip size={12} aria-hidden="true" /> {label}</button>
      {open && (
        <Modal title="Evidencia del aviso" onClose={() => setOpen(false)} wide>
          <ErrorNote message={error} />
          {!url && !error && <p className="muted">Cargando…</p>}
          {url && (
            <div className="evidence-view">
              <img src={url} alt="Evidencia adjunta por el alumno" />
              <a className="btn-mini" href={url} target="_blank" rel="noreferrer">Abrir en otra pestaña</a>
            </div>
          )}
        </Modal>
      )}
    </>
  )
}

export function LeaveRequestsPanel({ session }) {
  const { token, profile } = session
  const isStudent = profile.roleCode === 'student'
  // El instructor solo consulta los avisos de sus alumnos; resuelve el admin.
  const isInstructor = profile.roleCode === 'instructor'
  const canResolve = !isStudent && !isInstructor
  const { items, error, loading, reload } = useList('/api/leave-requests', token)
  const leaveTypes = useCatalog('LEAVE_TYPE', token)
  const [comments, setComments] = useState({})
  const [actionError, setActionError] = useState('')
  const [form, setForm] = useState({ startsOn: '', endsOn: '', reason: '', leaveTypeCode: '' })
  const [evidence, setEvidence] = useState(null)
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleCreate(e) {
    e.preventDefault()
    setFormError('')
    setSubmitting(true)
    try {
      await postLeaveRequest(token, form, evidence)
      setForm({ startsOn: '', endsOn: '', reason: '', leaveTypeCode: '' })
      setEvidence(null)
      reload()
    } catch (err) {
      setFormError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function resolve(request, statusCode) {
    setActionError('')
    try {
      await apiRequest(`/api/leave-requests/${request.id}/resolve`, {
        method: 'POST', token, body: { statusCode, adminComments: comments[request.id] || null },
      })
      reload()
    } catch (err) {
      setActionError(err.message)
    }
  }

  async function cancel(request) {
    setActionError('')
    try {
      await apiRequest(`/api/leave-requests/${request.id}/cancel`, { method: 'POST', token })
      reload()
    } catch (err) {
      setActionError(err.message)
    }
  }

  return (
    <div className="admin-wrap">
      {isInstructor && <MyInstructorAbsences token={token} />}
      {isStudent && (
        <section className="panel admin-form-panel">
          <h3>Solicitar permiso</h3>
          <form className="admin-form" onSubmit={handleCreate}>
            <label>Desde<input type="date" value={form.startsOn} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} required /></label>
            <label>Hasta<input type="date" value={form.endsOn} onChange={(e) => setForm({ ...form, endsOn: e.target.value })} required /></label>
            <label>Tipo
              <select value={form.leaveTypeCode} onChange={(e) => setForm({ ...form, leaveTypeCode: e.target.value })}>
                <option value="">Sin definir</option>
                {leaveTypes.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
              </select>
            </label>
            <label>Motivo<input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required /></label>
            <div className="full-field"><EvidencePicker file={evidence} onChange={setEvidence} /></div>
            <ErrorNote message={formError} />
            <button className="primary" disabled={submitting}>{submitting ? 'Enviando…' : 'Enviar solicitud'}</button>
          </form>
        </section>
      )}
      <section className="panel">
        <h3>{isStudent ? 'Mis solicitudes' : isInstructor ? 'Avisos de inasistencia de mis alumnos' : 'Solicitudes de permiso'}</h3>
        {canResolve && <p className="muted">La creación la hace el propio alumno; aquí se aprueba o rechaza. Sin correo: el alumno revisa el estado dentro de la app.</p>}
        {isInstructor && <p className="muted">Avisos de tus alumnos para tus clases. También te llegan como alerta; el administrador los aprueba o rechaza.</p>}
        {isStudent && <p className="muted">Para avisar que faltarás a una clase concreta, usa <b>Asistencia</b> o <b>Mi horario</b>: el aviso le llega a tu instructor.</p>}
        <ErrorNote message={error || actionError} />
        {loading ? <p className="muted">Cargando…</p> : (
          <div className="table-fit">
          <table className="admin-table">
            <thead><tr>{!isStudent && <th>Alumno</th>}<th>Clase</th><th>Fechas</th><th>Motivo</th><th>Estado</th><th>Comentario</th><th></th></tr></thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id}>
                  {!isStudent && <td>{r.student_name}</td>}
                  <td>{r.topic_id ? <><strong>{r.topic_title}</strong><br /><span className="muted">{r.component_name}</span></> : <span className="muted">Permiso por fechas</span>}</td>
                  <td>{r.topic_id ? r.starts_on : <>{r.starts_on} → {r.ends_on}</>}</td>
                  <td>{r.reason}{hasEvidenceImage(r) && <div className="evidence-cell"><EvidenceButton token={token} requestId={r.id} /></div>}</td>
                  <td><StatusPill label={r.status_label} /></td>
                  <td>
                    {canResolve && r.status_code === 'pending' ? (
                      <input placeholder="Comentario (opcional)" value={comments[r.id] || ''} onChange={(e) => setComments({ ...comments, [r.id]: e.target.value })} />
                    ) : (r.admin_comments || '—')}
                  </td>
                  <td className="row-actions">
                    {canResolve && r.status_code === 'pending' && (
                      <>
                        <button className="btn-mini" onClick={() => resolve(r, 'approved')}>Aprobar</button>
                        <button className="btn-mini" onClick={() => resolve(r, 'rejected')}>Rechazar</button>
                      </>
                    )}
                    {isStudent && r.status_code === 'pending' && (
                      <button className="btn-mini" onClick={() => cancel(r)}>Cancelar</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
    </div>
  )
}

// Feriados nacionales de Peru: se cargan (o recargan) por año en el
// calendario del tenant. Los que ya existen en esa fecha no se tocan.
function PeruHolidaysLoader({ token, isSuperAdmin, tenants, onLoaded }) {
  const thisYear = new Date().getFullYear()
  const [year, setYear] = useState(thisYear)
  const [tenantId, setTenantId] = useState('')
  const [preview, setPreview] = useState([])
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setResult(null)
    apiRequest(`/api/holidays/peru/${year}`, { token }).then(({ data }) => setPreview(data)).catch(() => setPreview([]))
  }, [year, token])

  async function load() {
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const { data } = await apiRequest('/api/holidays/peru', {
        method: 'POST', token, body: { year, ...(isSuperAdmin ? { tenantId: tenantId ? Number(tenantId) : null } : {}) },
      })
      setResult(data)
      onLoaded()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel admin-form-panel holiday-loader">
      <div className="holiday-loader-head">
        <div>
          <h3>Feriados de Perú</h3>
          <p className="muted">Carga los feriados nacionales del año (incluye Jueves y Viernes Santo de ese año). La generación de horarios los salta automáticamente. Los días no laborables que decrete el gobierno agrégalos abajo.</p>
        </div>
        <div className="holiday-loader-actions">
          {isSuperAdmin && (
            <label>Tenant
              <select value={tenantId} onChange={(e) => setTenantId(e.target.value)}>
                <option value="">Selecciona…</option>
                {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          )}
          <label>Año
            <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {[thisYear - 1, thisYear, thisYear + 1, thisYear + 2].map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <button type="button" className="primary" onClick={load} disabled={busy || (isSuperAdmin && !tenantId)}>{busy ? 'Cargando…' : `Recargar feriados ${year}`}</button>
        </div>
      </div>
      <ErrorNote message={error} />
      {result && (
        <p className="temp-password-box" role="status">
          {result.added.length ? `Se agregaron ${result.added.length} feriado${result.added.length === 1 ? '' : 's'} de ${result.year}.` : `Los feriados de ${result.year} ya estaban cargados.`}
          {result.existing.length > 0 && result.added.length > 0 ? ` ${result.existing.length} ya existían.` : ''}
        </p>
      )}
      {preview.length > 0 && (
        <ul className="holiday-chips" aria-label={`Feriados de Perú ${year}`}>
          {preview.map((h) => <li key={h.date}><b>{formatDay(h.date, { weekday: false })}</b> {h.name}</li>)}
        </ul>
      )}
    </section>
  )
}

export function HolidaysPanel({ session }) {
  const { token, profile } = session
  const isSuperAdmin = profile.roleCode === 'super_admin'
  const { items, error, loading, reload } = useList('/api/holidays', token)
  const { items: tenants } = useList(isSuperAdmin ? '/api/tenants' : '', token)
  const types = useCatalog('HOLIDAY_TYPE', token)
  const [form, setForm] = useState({ tenantId: '', holidayOn: '', name: '', typeCode: '' })
  const [formError, setFormError] = useState('')

  async function handleCreate(e) {
    e.preventDefault()
    setFormError('')
    try {
      await apiRequest('/api/holidays', {
        method: 'POST', token,
        body: { ...form, tenantId: isSuperAdmin ? (form.tenantId ? Number(form.tenantId) : null) : undefined },
      })
      setForm({ tenantId: '', holidayOn: '', name: '', typeCode: '' })
      reload()
    } catch (err) {
      setFormError(err.message)
    }
  }

  return (
    <div className="admin-wrap">
      <PeruHolidaysLoader token={token} isSuperAdmin={isSuperAdmin} tenants={tenants} onLoaded={reload} />
      <section className="panel admin-form-panel">
        <h3>Nuevo feriado</h3>
        <form className="admin-form" onSubmit={handleCreate}>
          {isSuperAdmin && (
            <label>Tenant
              <select value={form.tenantId} onChange={(e) => setForm({ ...form, tenantId: e.target.value })} required>
                <option value="">Selecciona…</option>
                {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          )}
          <label>Fecha<input type="date" value={form.holidayOn} onChange={(e) => setForm({ ...form, holidayOn: e.target.value })} required /></label>
          <label>Nombre<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
          <label>Tipo
            <select value={form.typeCode} onChange={(e) => setForm({ ...form, typeCode: e.target.value })}>
              <option value="">Sin definir</option>
              {types.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
            </select>
          </label>
          <ErrorNote message={formError} />
          <button className="primary">Crear feriado</button>
        </form>
      </section>
      <section className="panel">
        <h3>Feriados del calendario</h3>
        <p className="muted">Ningún tema puede programarse automáticamente en estas fechas; el procedimiento almacenado lo bloquea.</p>
        <ErrorNote message={error} />
        {loading ? <p className="muted">Cargando…</p> : (
          <div className="table-fit">
          <table className="admin-table">
            <thead><tr><th>Fecha</th><th>Nombre</th><th>Tipo</th></tr></thead>
            <tbody>
              {items.map((h) => (
                <tr key={h.id}><td>{h.holiday_on}</td><td>{h.name}</td><td>{h.type_label || '—'}</td></tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
    </div>
  )
}

// Por defecto todos "Presente": el instructor solo toca las filas de
// ausentes o ausentes parciales (tarde/retirado), en vez de marcar fila
// por fila. Un solo "Guardar asistencia" al final guarda todo el roster.
const DEFAULT_ATTENDANCE_STATUS = 'present'

// embedded: abierto dentro de un modal (Avance), sin el enlace de volver.
// Tono de cada estado de asistencia (para el chip activo y el resumen).
const ATTENDANCE_TONE = { present: 'ok', late: 'warn', left_early: 'warn', absent: 'bad', justified_absent: 'info', approved_leave: 'info' }
const ATTENDANCE_SUMMARY = [['present', 'Presentes'], ['late', 'Tarde'], ['left_early', 'Retirados'], ['absent', 'Ausentes'], ['justified_absent', 'Justificados'], ['approved_leave', 'Con permiso']]
const longTopicDate = (iso) => {
  if (!iso) return 'Sin fecha programada'
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00`)
  const s = d.toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function InstructorAttendancePanel({ session, topic, onBack, embedded = false }) {
  const { token } = session
  const { items, error, loading, reload } = useList(`/api/topics/${topic.id}/attendance`, token)
  const statuses = useCatalog('ATTENDANCE_STATUS', token)
  const reasons = useCatalog('ABSENCE_REASON', token)
  const [draft, setDraft] = useState({})
  const [actionError, setActionError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveResult, setSaveResult] = useState('')
  const [topicStatus, setTopicStatus] = useState(topic.status_code)
  const [completionSaving, setCompletionSaving] = useState(false)
  const [showMaterial, setShowMaterial] = useState(false)
  const [query, setQuery] = useState('')

  function statusFor(row) {
    return draft[row.student_id]?.statusCode ?? row.status_code ?? DEFAULT_ATTENDANCE_STATUS
  }

  function patch(studentId, fields) {
    setSaveResult('')
    setDraft((d) => ({ ...d, [studentId]: { ...d[studentId], ...fields } }))
  }

  function setStatus(row, statusCode) {
    patch(row.student_id, statusCode === 'present' ? { statusCode, reasonCode: '' } : { statusCode })
  }

  // Un cambio pendiente = difiere de lo guardado (o el alumno aun no tiene registro).
  const isChanged = (row) => {
    const d = draft[row.student_id]
    if (!d) return false
    return (d.statusCode !== undefined && d.statusCode !== (row.status_code ?? DEFAULT_ATTENDANCE_STATUS))
      || (d.reasonCode !== undefined && (d.reasonCode || '') !== (row.reason_code || ''))
      || (d.observations !== undefined && (d.observations || '') !== (row.observations || ''))
  }
  const neverSaved = items.filter((r) => !r.status_code).length
  const pending = items.filter(isChanged).length
  const counts = useMemo(() => {
    const map = {}
    for (const row of items) { const s = statusFor(row); map[s] = (map[s] || 0) + 1 }
    return map
  }, [items, draft])
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? items.filter((r) => (r.student_name || '').toLowerCase().includes(q)) : items
  }, [items, query])

  async function saveAll() {
    setActionError('')
    setSaveResult('')
    setSaving(true)
    try {
      for (const row of items) {
        await apiRequest(`/api/topics/${topic.id}/attendance`, {
          method: 'POST', token,
          body: {
            studentId: row.student_id, statusCode: statusFor(row),
            reasonCode: draft[row.student_id]?.reasonCode ?? row.reason_code ?? null,
            observations: draft[row.student_id]?.observations ?? row.observations ?? null,
          },
        })
      }
      setSaveResult(`Asistencia guardada para ${items.length} alumno${items.length === 1 ? '' : 's'}.`)
      setDraft({})
      reload()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function markCompletion(statusCode) {
    setCompletionSaving(true)
    setActionError('')
    try {
      await apiRequest(`/api/topics/${topic.id}/status`, {
        method: 'POST', token,
        // Fecha real = la de la clase (si se marca despues), u hoy en hora local si se dicto antes.
        body: { statusCode, actualDate: statusCode === 'completed' ? classActualDate(topic.scheduled_on) : null },
      })
      setTopicStatus(statusCode)
    } catch (err) {
      setActionError(err.message)
    } finally {
      setCompletionSaving(false)
    }
  }

  const statusLabel = (code) => statuses.find((s) => s.code === code)?.label || code
  return (
    <div className={embedded ? 'at-wrap embedded' : 'admin-wrap at-wrap'}>
      {!embedded && <button className="text-button crumb-back" onClick={onBack}>← Volver al temario</button>}
      <section className="panel at-head">
        <div className="at-head-row">
          <div>
            {!embedded && <h3>Asistencia — {topic.title}</h3>}
            <p className="at-date"><Calendar size={15} aria-hidden="true" /> {longTopicDate(topic.scheduled_on)}</p>
          </div>
          <button type="button" className="btn-mini" onClick={() => setShowMaterial(true)}>Ver material</button>
        </div>
        <div className="at-completion" role="group" aria-label="¿Se completó el tema en la hora asignada?">
          <span>¿Se completó el tema en la hora asignada?</span>
          <div className="at-seg">
            <button type="button" className={topicStatus === 'completed' ? 'on ok' : ''} aria-pressed={topicStatus === 'completed'} disabled={completionSaving} onClick={() => markCompletion('completed')}>Sí, completo</button>
            <button type="button" className={topicStatus === 'delayed' ? 'on warn' : ''} aria-pressed={topicStatus === 'delayed'} disabled={completionSaving} onClick={() => markCompletion('delayed')}>No, quedó atrasado</button>
          </div>
        </div>
      </section>

      <section className="panel at-list-panel">
        <ErrorNote message={error || actionError} />
        {loading ? <p className="muted">Cargando…</p> : items.length === 0 ? <p className="muted">No hay alumnos inscritos en este componente todavía.</p> : (
          <>
            <div className="at-summary" aria-live="polite">
              {ATTENDANCE_SUMMARY.filter(([code]) => code === 'present' || counts[code]).map(([code, label]) => (
                <span key={code} className={`at-count ${ATTENDANCE_TONE[code]}`}><strong>{counts[code] || 0}</strong> {label}</span>
              ))}
              <span className="at-total muted">de {items.length} alumno{items.length === 1 ? '' : 's'}</span>
            </div>
            <div className="at-tools">
              {items.length > 6 && (
                <label className="cc-search at-search"><span className="sr-only">Buscar alumno</span>
                  <input type="search" placeholder="Buscar alumno…" value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
              )}
              <button type="button" className="btn-mini" onClick={() => items.forEach((r) => setStatus(r, 'present'))}>Todos presentes</button>
            </div>
            <p className="muted at-hint">Todos empiezan como “Presente”: marca solo a quien llegó tarde, se retiró o faltó.{neverSaved ? ` ${neverSaved} alumno${neverSaved === 1 ? '' : 's'} sin registro guardado aún.` : ''}</p>
            <ul className="at-list">
              {visible.map((row) => {
                const current = statusFor(row)
                const absentLike = current !== 'present'
                return (
                  <li key={row.student_id} className={`at-row ${ATTENDANCE_TONE[current] || ''}${isChanged(row) ? ' changed' : ''}`}>
                    <div className="at-person">
                      <strong>{row.student_name}</strong>
                      <span className="at-tags">
                        {row.student_is_active === false && <span className="pill pill-inactive">Inactivo</span>}
                        {row.leave_status_code && <span className="pill pill-leave" title={row.leave_reason ? `Motivo: ${row.leave_reason}` : undefined}>Avisó inasistencia{row.leave_status_code === 'approved' ? ' · aprobada' : ''}</span>}
                        {isChanged(row) && <span className="at-dot">Sin guardar</span>}
                      </span>
                    </div>
                    <div className="at-status" role="radiogroup" aria-label={`Asistencia de ${row.student_name}`}>
                      {statuses.map((s) => (
                        <button key={s.code} type="button" role="radio" aria-checked={current === s.code}
                          className={current === s.code ? `on ${ATTENDANCE_TONE[s.code] || ''}` : ''}
                          onClick={() => setStatus(row, s.code)}>{s.label}</button>
                      ))}
                    </div>
                    {absentLike && (
                      <div className="at-extra">
                        <label><span>Motivo</span>
                          <select value={draft[row.student_id]?.reasonCode ?? row.reason_code ?? ''} onChange={(e) => patch(row.student_id, { reasonCode: e.target.value })}>
                            <option value="">Sin motivo</option>
                            {reasons.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
                          </select>
                        </label>
                        <label className="at-obs"><span>Observación</span>
                          <input placeholder={`Opcional (${statusLabel(current).toLowerCase()})`} value={draft[row.student_id]?.observations ?? row.observations ?? ''} onChange={(e) => patch(row.student_id, { observations: e.target.value })} maxLength={500} />
                        </label>
                      </div>
                    )}
                  </li>
                )
              })}
              {!visible.length && <li className="muted at-empty">Ningún alumno coincide con “{query}”.</li>}
            </ul>
          </>
        )}
      </section>

      {items.length > 0 && (
        <div className="at-footer">
          <span className={pending || neverSaved ? 'at-pending' : 'muted'} role="status">
            {saveResult || (pending ? `${pending} cambio${pending === 1 ? '' : 's'} sin guardar` : neverSaved ? 'Asistencia aún no registrada' : 'Todo guardado')}
          </span>
          <button className="primary" disabled={saving} onClick={saveAll}>{saving ? 'Guardando…' : 'Guardar asistencia'}</button>
        </div>
      )}
      {showMaterial && <MaterialViewer session={session} topic={topic} onClose={() => setShowMaterial(false)} />}
    </div>
  )
}

function InstructorTopicsPanel({ session, group, onBack }) {
  const { token } = session
  const { items, error, loading } = useList(`/api/groups/${group.id}/topics`, token)
  const [selectedTopic, setSelectedTopic] = useState(null)
  const [materialTopic, setMaterialTopic] = useState(null)

  if (selectedTopic) {
    return <InstructorAttendancePanel session={session} topic={selectedTopic} onBack={() => setSelectedTopic(null)} />
  }

  return (
    <div className="admin-wrap">
      <button className="text-button crumb-back" onClick={onBack}>← Volver a mis clases</button>
      <section className="panel">
        <h3>Temario — {group.component_name} ({group.name})</h3>
        <ErrorNote message={error} />
        {loading ? <p className="muted">Cargando…</p> : items.length === 0 ? <p className="muted">Este grupo todavía no tiene temas.</p> : (
          <div className="table-fit">
          <table className="admin-table">
            <thead><tr><th>Título</th><th>Programado</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {items.map((t) => (
                <tr key={t.id}>
                  <td>{t.title}</td>
                  <td>{t.scheduled_on || '—'}</td>
                  <td><StatusPill label={t.status_label} /></td>
                  <td className="row-actions">
                    <button className="btn-mini" onClick={() => setMaterialTopic(t)}>Ver material</button>
                    <button className="btn-mini" onClick={() => setSelectedTopic(t)}>Tomar asistencia</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
      {materialTopic && <MaterialViewer session={session} topic={materialTopic} onClose={() => setMaterialTopic(null)} />}
    </div>
  )
}

// Calendario semanal del instructor (todas sus clases, cualquier
// componente/programa), coloreado por grupo para distinguirlas de un
// vistazo. "Hoy" vuelve a la semana actual.
function InstructorWeeklyCalendar({ session, onSelectTopic }) {
  const { token, profile } = session
  const { items: topics, loading, error } = useList('/api/my/topics', token)
  const { items: holidays } = useList(profile.tenantId ? `/api/holidays?tenantId=${profile.tenantId}` : '/api/holidays', token)
  const [weekStart, setWeekStart] = useState(null)

  useEffect(() => {
    if (weekStart === null) setWeekStart(startOfWeek(new Date().toISOString().slice(0, 10)))
  }, [weekStart])

  const colorByGroupId = useMemo(() => {
    const ids = [...new Set(topics.map((t) => t.group_id))]
    const map = new Map()
    ids.forEach((id, i) => map.set(id, GROUP_COLORS[i % GROUP_COLORS.length]))
    return map
  }, [topics])

  if (loading || !weekStart) return <p className="muted">Cargando…</p>

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const holidaySet = new Set(holidays.map((h) => h.holiday_on))
  const topicsByDate = new Map()
  topics.forEach((t) => {
    if (!t.scheduled_on) return
    if (!topicsByDate.has(t.scheduled_on)) topicsByDate.set(t.scheduled_on, [])
    topicsByDate.get(t.scheduled_on).push(t)
  })

  return (
    <section className="panel">
      <h3>Mi calendario semanal</h3>
      <div className="week-nav">
        <button className="btn-mini" onClick={() => setWeekStart(addDays(weekStart, -7))}>← Semana anterior</button>
        <strong>{formatDayLabel(days[0])} – {formatDayLabel(days[6])}</strong>
        <button className="btn-mini" onClick={() => setWeekStart(addDays(weekStart, 7))}>Semana siguiente →</button>
        <button className="btn-mini" onClick={() => setWeekStart(startOfWeek(new Date().toISOString().slice(0, 10)))}>Hoy</button>
      </div>
      <ErrorNote message={error} />
      <div className="week-grid">
        {days.map((d) => {
          const iso = toISODate(d)
          const dayTopics = (topicsByDate.get(iso) || []).slice().sort((a, b) => a.component_name.localeCompare(b.component_name))
          const isHoliday = holidaySet.has(iso)
          return (
            <div key={iso} className={isHoliday ? 'week-day holiday' : 'week-day'}>
              <div className="week-day-head">{formatDayLabel(d)}</div>
              {isHoliday && <div className="week-day-holiday-tag">Feriado</div>}
              {dayTopics.length === 0 && !isHoliday && <p className="muted week-day-empty">Sin clases</p>}
              {dayTopics.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  className="week-topic week-topic-clickable"
                  style={{ borderLeft: `3px solid ${colorByGroupId.get(t.group_id)}` }}
                  onClick={() => onSelectTopic?.(t)}
                >
                  <strong>{t.component_name}</strong>
                  <span>{t.title}</span>
                  <small>{t.group_name} · {t.program_name}</small>
                </button>
              ))}
            </div>
          )
        })}
      </div>
    </section>
  )
}

// Ver temario y las clases del calendario llevan a las mismas secciones
// Temarios y Asistencia (con el grupo / la clase ya elegidos).
export function InstructorClassesPanel({ session, navigate }) {
  const { token } = session
  const { items, error, loading } = useList('/api/my/groups', token)
  const [selectedGroup, setSelectedGroup] = useState(null)
  const [selectedTopic, setSelectedTopic] = useState(null)
  const [materialGroup, setMaterialGroup] = useState(null)

  if (selectedTopic) {
    return <InstructorAttendancePanel session={session} topic={selectedTopic} onBack={() => setSelectedTopic(null)} />
  }
  if (selectedGroup) {
    return <InstructorTopicsPanel session={session} group={selectedGroup} onBack={() => setSelectedGroup(null)} />
  }

  return (
    <div className="admin-wrap">
      <InstructorWeeklyCalendar session={session} onSelectTopic={(t) => (navigate ? navigate('Asistencia', { groupId: t.group_id, topicId: t.id }) : setSelectedTopic(t))} />
      <section className="panel">
        <h3>Mis grupos</h3>
        <ErrorNote message={error} />
        {loading ? <p className="muted">Cargando…</p> : items.length === 0 ? <p className="muted">Todavía no tienes grupos asignados.</p> : (
          <div className="table-fit">
          <table className="admin-table">
            <thead><tr><th>Programa</th><th>Componente</th><th>Grupo</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {items.map((g) => (
                <tr key={g.id}>
                  <td>{g.program_name} · {g.cohort}</td>
                  <td>{g.component_name}</td>
                  <td>{g.name}</td>
                  <td><StatusPill label={g.status_label} /></td>
                  <td className="row-actions">
                    <button className="btn-mini" onClick={() => (navigate ? navigate('Temarios', { groupId: g.id }) : setSelectedGroup(g))}>Ver temario</button>
                    <button className="btn-mini" onClick={() => setMaterialGroup(g)}>Material</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
      {materialGroup && (
        <Modal title={`Material — ${materialGroup.component_name}`} onClose={() => setMaterialGroup(null)} wide>
          <ComponentMaterialBox session={session} componentId={materialGroup.component_id} />
        </Modal>
      )}
    </div>
  )
}

export function AlertsPanel({ session }) {
  const { token, profile } = session
  const isAdmin = profile.roleCode === 'super_admin' || profile.roleCode === 'tenant_admin'
  const { items, error, loading, reload } = useList('/api/alerts', token)
  const [detecting, setDetecting] = useState(false)
  const [detectMessage, setDetectMessage] = useState('')
  const [actionError, setActionError] = useState('')

  async function detect() {
    setDetecting(true)
    setDetectMessage('')
    setActionError('')
    try {
      const res = await apiRequest('/api/alerts/detect', { method: 'POST', token })
      setDetectMessage(`${res.data.alerts_created} alerta(s) nueva(s) detectada(s).`)
      reload()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setDetecting(false)
    }
  }

  async function markRead(alert) {
    setActionError('')
    try {
      await apiRequest(`/api/alerts/${alert.id}/read`, { method: 'POST', token })
      reload()
    } catch (err) {
      setActionError(err.message)
    }
  }

  return (
    <div className="admin-wrap">
      <section className="panel">
        <div className="panel-head">
          <div>
            <h3>Alertas</h3>
            <p className="muted">{isAdmin ? 'Generadas por el sistema a partir del estado actual (sin correo ni cron: se disparan bajo demanda).' : 'Alertas dirigidas a ti.'}</p>
          </div>
          {isAdmin && <button className="btn-mini" onClick={detect} disabled={detecting}>{detecting ? 'Detectando…' : 'Detectar alertas'}</button>}
        </div>
        {detectMessage && <p className="temp-password-box">{detectMessage}</p>}
        <ErrorNote message={error || actionError} />
        {loading ? <p className="muted">Cargando…</p> : items.length === 0 ? <p className="muted">No hay alertas por ahora.</p> : (
          <div className="table-fit">
          <table className="admin-table">
            <thead><tr><th>Prioridad</th><th>Alerta</th><th>Generada</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.id}>
                  <td><span className={`pill priority-${a.priority_code}`}>{a.priority_label}</span></td>
                  <td><strong>{a.title}</strong><br /><span className="muted">{a.description}</span></td>
                  <td>{new Date(a.generated_at).toLocaleString()}</td>
                  <td><StatusPill label={a.status_label} /></td>
                  <td>{a.status_code === 'open' && <button className="btn-mini" onClick={() => markRead(a)}>Marcar leída</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
    </div>
  )
}

const REPORT_OPTIONS = [
  { key: 'attendance-by-program', label: 'Asistencia por programa' },
  { key: 'attendance-by-component', label: 'Asistencia por componente' },
  { key: 'attendance-by-student', label: 'Asistencia por alumno' },
  { key: 'absences-unjustified', label: 'Inasistencias no justificadas' },
  { key: 'absences-justified', label: 'Inasistencias justificadas' },
  { key: 'program-progress', label: 'Avance por programa' },
  { key: 'component-progress', label: 'Avance por componente (grupo)' },
  { key: 'instructor-compliance', label: 'Cumplimiento de instructores' },
  { key: 'delayed-topics', label: 'Temas atrasados' },
  { key: 'ahead-topics', label: 'Temas adelantados' },
  { key: 'leave-requests-summary', label: 'Resumen de solicitudes de permiso' },
  { key: 'period-comparison', label: 'Comparativo por periodo' },
]

const REPORT_COLUMN_LABELS = {
  program_id: 'ID Programa', program_name: 'Programa', component_id: 'ID Componente', component_name: 'Componente',
  student_id: 'ID Alumno', student_name: 'Alumno', instructor_id: 'ID Instructor', instructor_name: 'Instructor',
  tenant_id: 'Tenant', total_records: 'Registros', present_count: 'Presentes', absent_count: 'Ausentes',
  justified_count: 'Justificadas', attendance_rate: '% Asistencia', status_label: 'Estado', status_code: 'Código',
  total_topics: 'Temas totales', completed_topics: 'Temas completados', delayed_topics: 'Temas atrasados',
  progress_pct: '% Avance', due_topics: 'Temas vencidos', compliance_pct: '% Cumplimiento', topic_id: 'ID Tema',
  title: 'Tema', scheduled_on: 'Programado', actual_date: 'Fecha real', days_late: 'Días de atraso',
  days_ahead: 'Días de adelanto', reason_label: 'Motivo', observations: 'Observaciones',
  enrolled_students: 'Alumnos inscritos', total: 'Total',
  period_label: 'Periodo', period_start: 'Desde', period_end: 'Hasta', attendance_records: 'Registros de asistencia',
  leave_requests_created: 'Permisos solicitados',
}

function reportPath(key) {
  if (key === 'absences-unjustified') return '/api/reports/absences/unjustified'
  if (key === 'absences-justified') return '/api/reports/absences/justified'
  return `/api/reports/${key}`
}

function formatReportCell(value) {
  if (value === null || value === undefined || value === '') return '—'
  return String(value)
}

export function ReportsPanel({ session }) {
  const { token } = session
  const [reportKey, setReportKey] = useState(REPORT_OPTIONS[0].key)
  const [rows, setRows] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [period, setPeriod] = useState({ start: '', end: '' })

  const isPeriodComparison = reportKey === 'period-comparison'

  useEffect(() => {
    if (isPeriodComparison) {
      setRows([])
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError('')
    apiRequest(reportPath(reportKey), { token })
      .then((res) => { if (!cancelled) setRows(res.data || []) })
      .catch((err) => { if (!cancelled) setError(err.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [reportKey, token, isPeriodComparison])

  async function runPeriodComparison(e) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await apiRequest(`/api/reports/period-comparison?start=${period.start}&end=${period.end}`, { token })
      setRows(res.data || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const columns = rows.length > 0 ? Object.keys(rows[0]) : []

  return (
    <div className="admin-wrap">
      {isPeriodComparison && (
        <section className="panel admin-form-panel">
          <h3>Comparativo por periodo</h3>
          <p className="muted">Compara el rango elegido contra el periodo inmediatamente anterior de igual duración.</p>
          <form className="admin-form" onSubmit={runPeriodComparison}>
            <label>Desde<input type="date" value={period.start} onChange={(e) => setPeriod({ ...period, start: e.target.value })} required /></label>
            <label>Hasta<input type="date" value={period.end} onChange={(e) => setPeriod({ ...period, end: e.target.value })} required /></label>
            <button className="primary">Comparar</button>
          </form>
        </section>
      )}
      <section className="panel">
        <div className="panel-head">
          <div>
            <h3>Reportes</h3>
            <p className="muted">Calculados por completo en el procedimiento almacenado; esta pantalla solo los muestra.</p>
          </div>
          <select value={reportKey} onChange={(e) => setReportKey(e.target.value)}>
            {REPORT_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </div>
        <ErrorNote message={error} />
        {loading ? <p className="muted">Cargando…</p> : rows.length === 0 ? <p className="muted">Sin datos para este reporte todavía.</p> : (
          <div className="report-table-scroll">
            <div className="table-fit">
            <table className="admin-table">
              <thead><tr>{columns.map((c) => <th key={c}>{REPORT_COLUMN_LABELS[c] || c}</th>)}</tr></thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i}>{columns.map((c) => <td key={c}>{formatReportCell(row[c])}</td>)}</tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

// Recordatorios de clase por correo (la vispera y/o el mismo dia). El admin
// configura su tenant; el super admin elige el tenant.
function ClassRemindersSettings({ session }) {
  const { token, profile } = session
  const isSuper = profile.roleCode === 'super_admin'
  const { items: tenants } = useList(isSuper ? '/api/tenants' : '', token)
  const [tenantId, setTenantId] = useState(isSuper ? '' : profile.tenantId)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState('')

  useEffect(() => {
    if (isSuper && !tenantId && tenants.length) setTenantId(tenants[0].id)
  }, [isSuper, tenantId, tenants])

  useEffect(() => {
    if (!tenantId) return
    let cancelled = false
    setData(null); setError(''); setSaved('')
    apiRequest(`/api/tenants/${tenantId}/reminders`, { token })
      .then((res) => { if (!cancelled) setData(res.data) })
      .catch((err) => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [tenantId, token])

  async function save(next) {
    const previous = data
    setData(next)
    setSaving(true); setError(''); setSaved('')
    try {
      const res = await apiRequest(`/api/tenants/${tenantId}/reminders`, { method: 'PUT', token, body: { dayBefore: next.dayBefore, sameDay: next.sameDay } })
      setData(res.data)
      setSaved(next.dayBefore || next.sameDay ? 'Guardado. Los recordatorios se envían solos.' : 'Guardado. Recordatorios apagados.')
    } catch (err) {
      setData(previous)
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const ago = data?.lastSentMinutesAgo
  const lastSent = ago === null || ago === undefined ? null : ago < 1 ? 'hace un momento' : ago < 60 ? `hace ${ago} min` : ago < 1440 ? `hace ${Math.round(ago / 60)} h` : `hace ${Math.round(ago / 1440)} días`
  return (
    <section className="panel admin-form-panel reminders-panel">
      <h3>Recordatorios de clase por correo</h3>
      <p className="muted">Cada alumno y profesor recibe un correo con sus clases: el horario, el curso y el enlace para unirse. Un solo correo por persona y día, aunque tenga varias clases.</p>
      {isSuper && (
        <label>Tenant
          <select value={tenantId} onChange={(e) => setTenantId(Number(e.target.value))}>
            {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      )}
      {!data && !error && <p className="muted">Cargando…</p>}
      {data && (
        <>
          {!data.mailEnabled && <p className="rem-warning">El envío de correos no está activo en este ambiente: la configuración se guarda, pero no saldrá ningún correo hasta activarlo.</p>}
          <label className="checkbox-field">
            <input type="checkbox" checked={data.dayBefore} disabled={saving} onChange={(e) => save({ ...data, dayBefore: e.target.checked })} />
            <span><strong>Un día antes</strong> · desde las {data.dayBeforeFromHour}:00 se avisan las clases de mañana</span>
          </label>
          <label className="checkbox-field">
            <input type="checkbox" checked={data.sameDay} disabled={saving} onChange={(e) => save({ ...data, sameDay: e.target.checked })} />
            <span><strong>El mismo día</strong> · desde las {data.sameDayFromHour}:00 se avisan las clases de hoy que aún no empiezan</span>
          </label>
          <p className="muted rem-stats">Horas de {data.timezone === 'America/Lima' ? 'Perú' : data.timezone}. Correos enviados en los últimos 7 días: <strong>{data.sentLast7Days}</strong>{lastSent ? ` · último: ${lastSent}` : ''}</p>
        </>
      )}
      {saved && <p className="temp-password-box" role="status">{saved}</p>}
      <ErrorNote message={error} />
    </section>
  )
}

// Slack: cada programa puede tener su canal (Incoming Webhook) donde llegan
// los recordatorios de las clases de hoy, 1 hora y 15 minutos antes, con el
// enlace de Teams/Meet. La URL del webhook nunca vuelve completa del servidor.
const SLACK_EMPTY = { webhookUrl: '', channelName: '', remind60: true, remind15: true }
function SlackSettings({ session }) {
  const { token, profile } = session
  const isSuper = profile.roleCode === 'super_admin'
  const { items: tenants } = useList(isSuper ? '/api/tenants' : '', token)
  const [tenantId, setTenantId] = useState(isSuper ? '' : profile.tenantId)
  const [programs, setPrograms] = useState(null)
  const [programId, setProgramId] = useState('')
  const [form, setForm] = useState(SLACK_EMPTY)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => { if (isSuper && !tenantId && tenants.length) setTenantId(tenants[0].id) }, [isSuper, tenantId, tenants])
  const load = useCallback(async (keepProgram) => {
    if (!tenantId) return
    try {
      const res = await apiRequest(`/api/tenants/${tenantId}/slack`, { token })
      const list = res.data || []
      setPrograms(list)
      setProgramId((prev) => {
        const keep = keepProgram && list.some((p) => p.programId === prev) ? prev : (list.find((p) => p.configured) || list[0])?.programId || ''
        return keep
      })
    } catch (err) { setError(err.message) }
  }, [tenantId, token])
  useEffect(() => { setPrograms(null); setError(''); setNotice(''); load(false) }, [load])

  const current = programs?.find((p) => p.programId === programId)
  useEffect(() => {
    if (!current) return
    setForm({ webhookUrl: '', channelName: current.channelName, remind60: current.remind60, remind15: current.remind15 })
  }, [current?.programId, current?.configured]) // eslint-disable-line react-hooks/exhaustive-deps

  async function run(kind, fn, okMessage) {
    setBusy(kind); setError(''); setNotice('')
    try { await fn(); await load(true); setNotice(okMessage) } catch (err) { setError(err.message) } finally { setBusy('') }
  }
  const save = (e) => {
    e.preventDefault()
    run('save', () => apiRequest(`/api/programs/${programId}/slack`, { method: 'PUT', token, body: { webhookUrl: form.webhookUrl.trim() || null, channelName: form.channelName, remind60: form.remind60, remind15: form.remind15 } }),
      form.remind60 || form.remind15 ? 'Guardado. Los recordatorios llegarán solos al canal.' : 'Guardado. Recordatorios de Slack apagados para este programa.')
  }
  const test = () => run('test', () => apiRequest(`/api/programs/${programId}/slack/test`, { method: 'POST', token }), 'Mensaje de prueba enviado. Revisa el canal en Slack.')
  const remove = () => {
    if (!window.confirm('¿Quitar el canal de Slack de este programa? Dejarán de llegar los recordatorios.')) return
    run('remove', () => apiRequest(`/api/programs/${programId}/slack`, { method: 'DELETE', token }), 'Canal quitado.')
  }
  const lastSent = current?.lastSentAt ? new Date(current.lastSentAt).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null

  return (
    <section className="panel admin-form-panel reminders-panel slack-panel">
      <h3>Recordatorios de clase en Slack</h3>
      <p className="muted">Avisa en el canal del programa las clases de hoy, 1 hora antes y 15 minutos antes del inicio, con el botón para unirse por Teams o Meet.</p>
      {isSuper && (
        <label>Tenant
          <select value={tenantId} onChange={(e) => setTenantId(Number(e.target.value))}>
            {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      )}
      {!programs && !error && <p className="muted">Cargando…</p>}
      {programs && !programs.length && <p className="muted">No hay programas activos en este tenant.</p>}
      {programs && programs.length > 0 && (
        <form onSubmit={save} className="slack-form">
          <label>Programa
            <select value={programId} onChange={(e) => { setProgramId(Number(e.target.value)); setNotice(''); setError('') }}>
              {programs.map((p) => <option key={p.programId} value={p.programId}>{p.programName}{p.cohort ? ` · ${p.cohort}` : ''}{p.configured ? ' — conectado' : ''}</option>)}
            </select>
          </label>
          {current && (
            <>
              <p className={`slack-state ${current.configured ? (current.lastError ? 'is-error' : 'is-on') : ''}`} role="status">
                {current.configured
                  ? <>Conectado{current.channelName ? <> a <strong>#{current.channelName}</strong></> : ''} · webhook terminado en <code>…{current.webhookTail}</code>{lastSent ? ` · último aviso: ${lastSent}` : ''}</>
                  : 'Este programa aún no tiene canal de Slack.'}
              </p>
              {current.lastError && <p className="rem-warning">Último envío falló: {current.lastError}</p>}
              <div className="slack-fields">
                <label>URL del webhook de Slack
                  <input type="password" autoComplete="off" spellCheck={false} value={form.webhookUrl}
                    placeholder={current.configured ? 'Déjalo vacío para conservar el actual' : 'https://hooks.slack.com/services/…'}
                    onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })} />
                </label>
                <label>Canal (solo para mostrar)
                  <input value={form.channelName} maxLength={120} placeholder="ej.: nombre-del-canal" onChange={(e) => setForm({ ...form, channelName: e.target.value })} />
                </label>
              </div>
              <label className="checkbox-field">
                <input type="checkbox" checked={form.remind60} onChange={(e) => setForm({ ...form, remind60: e.target.checked })} />
                <span><strong>1 hora antes</strong> · aviso de la clase con el enlace para unirse</span>
              </label>
              <label className="checkbox-field">
                <input type="checkbox" checked={form.remind15} onChange={(e) => setForm({ ...form, remind15: e.target.checked })} />
                <span><strong>15 minutos antes</strong> · último aviso con el enlace</span>
              </label>
              <div className="slack-actions">
                <button className="primary" disabled={Boolean(busy)}>{busy === 'save' ? 'Guardando…' : 'Guardar'}</button>
                {current.configured && <button type="button" className="secondary" disabled={Boolean(busy)} onClick={test}>{busy === 'test' ? 'Enviando…' : 'Enviar mensaje de prueba'}</button>}
                {current.configured && <button type="button" className="link-danger" disabled={Boolean(busy)} onClick={remove}>Quitar canal</button>}
              </div>
              <p className="muted rem-stats">Solo avisa clases con día y hora en el horario del grupo. Avisos enviados en los últimos 7 días: <strong>{current.sentLast7Days}</strong></p>
            </>
          )}
        </form>
      )}
      {notice && <p className="temp-password-box" role="status">{notice}</p>}
      <ErrorNote message={error} />
    </section>
  )
}

// Tokens de API para aplicaciones externas (p.ej. el tracker que paga las
// horas dictadas). El token se muestra una sola vez al crearlo.
const TOKEN_EXPIRY_OPTIONS = [['90', '90 días'], ['365', '1 año'], ['', 'Sin vencimiento']]
function relativeAgo(min) {
  if (min === null || min === undefined) return 'Nunca'
  if (min < 1) return 'Hace un momento'
  if (min < 60) return `Hace ${min} min`
  if (min < 1440) return `Hace ${Math.round(min / 60)} h`
  return `Hace ${Math.round(min / 1440)} días`
}
function ApiTokensSettings({ session }) {
  const { token, profile } = session
  const isSuper = profile.roleCode === 'super_admin'
  const { items: tenants } = useList(isSuper ? '/api/tenants' : '', token)
  const [scope, setScope] = useState(isSuper ? '' : String(profile.tenantId))
  const [list, setList] = useState(null)
  const [form, setForm] = useState({ name: '', expires: '365' })
  const [created, setCreated] = useState(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  useEffect(() => { if (isSuper && !scope && tenants.length) setScope(String(tenants[0].id)) }, [isSuper, scope, tenants])
  const load = useCallback(() => {
    if (!scope) return
    apiRequest(`/api/api-tokens?tenantId=${scope}`, { token }).then((res) => setList(res.data || [])).catch((err) => setError(err.message))
  }, [scope, token])
  useEffect(() => { setList(null); setCreated(null); load() }, [load])

  async function create(e) {
    e.preventDefault()
    setBusy(true); setError(''); setCopied(false)
    try {
      const res = await apiRequest('/api/api-tokens', { method: 'POST', token, body: { name: form.name.trim(), tenantId: scope === 'global' ? null : Number(scope), expiresInDays: form.expires ? Number(form.expires) : null } })
      setCreated({ ...res.data, name: form.name.trim() })
      setForm({ name: '', expires: '365' })
      load()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  async function revoke(t) {
    if (!window.confirm(`¿Revocar el token “${t.name}”? La aplicación que lo usa dejará de conectarse al instante.`)) return
    setError('')
    try { await apiRequest(`/api/api-tokens/${t.id}`, { method: 'DELETE', token }); load() } catch (err) { setError(err.message) }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(created.token)
      setCopied(true)
    } catch {
      // Respaldo para navegadores sin acceso al portapapeles.
      const area = document.createElement('textarea')
      area.value = created.token
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'; area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      try { setCopied(document.execCommand('copy')) } catch { setCopied(false) }
      area.remove()
    }
  }
  const STATUS = { active: ['Activo', 'pill-ok'], expired: ['Vencido', 'pill-warn'], revoked: ['Revocado', 'pill-inactive'] }
  const sample = `curl -H "Authorization: Bearer ${created?.token || 'ftk_…'}" \
  "${origin}/api/external/v1/instructor-hours?programId=2&from=2026-11-01&to=2026-11-30"`

  return (
    <section className="panel admin-form-panel api-panel">
      <h3>Integraciones: tokens de API</h3>
      <p className="muted">Crea un token para que una aplicación externa (por ejemplo, el tracker de horas de trabajo) lea las <strong>horas dictadas por cada profesor</strong> en un programa y rango de fechas. Solo puede leer: no cambia nada en la plataforma.</p>
      {isSuper && (
        <label className="api-scope">Organización
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            {tenants.map((t) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
            <option value="global">Todas las organizaciones (token global)</option>
          </select>
        </label>
      )}
      <form className="api-create" onSubmit={create}>
        <label>Nombre del token<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} placeholder="Ej.: Tracker de horas" required /></label>
        <label>Vence
          <select value={form.expires} onChange={(e) => setForm({ ...form, expires: e.target.value })}>
            {TOKEN_EXPIRY_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <button className="primary" disabled={busy || !scope}>{busy ? 'Creando…' : 'Crear token'}</button>
      </form>
      {created && (
        <div className="api-created" role="status">
          <p><strong>Token “{created.name}” creado.</strong> Cópialo ahora y guárdalo en la aplicación externa: <strong>no se volverá a mostrar</strong>.</p>
          <div className="api-token-box">
            <code>{created.token}</code>
            <button type="button" className="btn-mini" onClick={copy}>{copied ? 'Copiado' : 'Copiar'}</button>
          </div>
          <p>Para ver todos los endpoints y probarlos, abre la <a href="/api/external/docs" target="_blank" rel="noopener">documentación Swagger</a> e ingresa este token.</p>
          <p className="muted">Ejemplo de uso:</p>
          <pre className="api-code">{sample}</pre>
        </div>
      )}
      <ErrorNote message={error} />
      {list === null ? <p className="muted">Cargando tokens…</p> : list.length === 0 ? <p className="muted api-empty">Todavía no hay tokens.</p> : (
        <div className="table-fit">
          <table className="admin-table api-table">
            <thead><tr><th>Nombre</th><th>Token</th><th>Estado</th><th>Último uso</th><th>Vence</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id}>
                  <td data-label="Nombre"><strong>{t.name}</strong><small className="muted api-by">{t.createdBy ? `Creado por ${t.createdBy}` : ''}</small></td>
                  <td data-label="Token"><code className="api-prefix">{t.prefix}…</code></td>
                  <td data-label="Estado"><span className={`pill ${STATUS[t.status]?.[1] || ''}`}>{STATUS[t.status]?.[0] || t.status}</span></td>
                  <td data-label="Último uso"><span>{relativeAgo(t.lastUsedMinutesAgo)}{t.useCount ? <small className="muted api-by">{t.useCount} consulta{t.useCount === 1 ? '' : 's'}</small> : null}</span></td>
                  <td data-label="Vence">{t.expiresInDays === null ? 'Nunca' : t.expiresInDays < 0 ? 'Venció' : t.expiresInDays === 0 ? 'Hoy' : `En ${t.expiresInDays} días`}</td>
                  <td className="api-actions">{t.status === 'active' && <button type="button" className="btn-mini btn-mini-danger" onClick={() => revoke(t)}>Revocar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <details className="api-docs">
        <summary>Cómo usar la API (para quien conecta la aplicación)</summary>
        <div className="api-docs-body">
          <p className="api-swagger"><a className="btn-mini" href="/api/external/docs" target="_blank" rel="noopener">Abrir documentación Swagger</a> <span className="muted">Pide el token para entrar; ahí se pueden probar los endpoints.</span></p>
          <p>Envía el token en cada pedido con la cabecera <code>Authorization: Bearer ftk_…</code>. Máximo 120 pedidos por minuto.</p>
          <h4>1. Programas disponibles</h4>
          <pre className="api-code">{`GET ${origin}/api/external/v1/programs`}</pre>
          <p>Devuelve el <code>id</code>, nombre, cohorte y fechas de cada programa de entrenamiento.</p>
          <h4>2. Horas dictadas por profesor</h4>
          <pre className="api-code">{`GET ${origin}/api/external/v1/instructor-hours?programId=2&from=2026-11-01&to=2026-11-30`}</pre>
          <ul>
            <li><code>programId</code> (obligatorio): el programa.</li>
            <li><code>from</code> y <code>to</code> (obligatorios, AAAA-MM-DD, inclusive): rango de fechas de las clases; máximo 366 días.</li>
            <li><code>instructorEmail</code> (opcional): solo las clases de ese profesor.</li>
            <li><code>format=csv</code> (opcional): descarga en CSV en lugar de JSON.</li>
          </ul>
          <p>La respuesta trae <code>totals</code> (clases, minutos y horas), <code>instructors</code> (horas por profesor) y <code>classes</code> (cada clase con fecha, hora de inicio y fin, minutos, profesor, curso y tema).</p>
          <h4>Cómo se calculan las horas</h4>
          <ul>
            <li>Solo cuentan las clases <strong>dictadas</strong> (temas marcados como dictados), por su fecha real.</li>
            <li>Los minutos salen del <strong>horario real del grupo</strong> ese día (por ejemplo 18:30–20:00 = 90 min). Si el grupo no tiene horario ese día, se usa la duración planificada del tema y se indica con <code>minutesSource: "planned"</code>.</li>
            <li>Si el profesor faltó y se registró un <strong>reemplazo</strong>, las horas son del reemplazo (<code>substitute: true</code>).</li>
            <li>Si cambió el profesor del grupo, cada clase se asigna a quien lo tenía a cargo en esa fecha.</li>
          </ul>
        </div>
      </details>
    </section>
  )
}

export function ChangePasswordPanel({ session }) {
  const { token, profile } = session
  const isTenantAdmin = profile.roleCode === 'tenant_admin'
  const { items: myTenant, reload: reloadTenant } = useList(isTenantAdmin ? '/api/tenants/me' : '', token)
  const tenant = isTenantAdmin ? myTenant : null
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setSuccess('')
    if (form.newPassword !== form.confirmPassword) {
      setError('La confirmación no coincide con la nueva contraseña.')
      return
    }
    setSubmitting(true)
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST', token, body: { currentPassword: form.currentPassword, newPassword: form.newPassword },
      })
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
      setSuccess('Contraseña actualizada.')
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="admin-wrap">
      {isTenantAdmin && tenant && (
        <section className="panel admin-form-panel">
          <h3>Marca de {tenant.name}</h3>
          <p className="muted">Logo y color se usan en la barra lateral y en el login propio de tu tenant.</p>
          <label>Logo</label>
          <LogoUploader
            session={session}
            tenantId={tenant.id}
            currentLogoUrl={tenant.logo_path ? `/uploads/${tenant.logo_path}` : null}
            onUploaded={reloadTenant}
          />
          <label>Color de marca</label>
          <BrandColorPicker session={session} tenantId={tenant.id} currentColor={tenant.brand_color} onSaved={reloadTenant} />
          <label>Link de acceso de tu tenant</label>
          <TenantLoginLink slug={tenant.slug} />
        </section>
      )}
      {(isTenantAdmin || profile.roleCode === 'super_admin') && <ClassRemindersSettings session={session} />}
      {(isTenantAdmin || profile.roleCode === 'super_admin') && <SlackSettings session={session} />}
      {(isTenantAdmin || profile.roleCode === 'super_admin') && <ApiTokensSettings session={session} />}
      <section className="panel admin-form-panel">
        <h3>Cambiar mi contraseña</h3>
        <p className="muted">Necesitas tu contraseña actual. Si la olvidaste, usa “¿Olvidaste tu contraseña?” en la pantalla de ingreso o pide a un administrador un enlace nuevo.</p>
        <form className="admin-form" onSubmit={handleSubmit}>
          <label>Contraseña actual<input type="password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} required /></label>
          <label>Nueva contraseña<input type="password" minLength={8} value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} required /></label>
          <label>Confirmar nueva contraseña<input type="password" minLength={8} value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} required /></label>
          <ErrorNote message={error} />
          {success && <p className="temp-password-box">{success}</p>}
          <button className="primary" disabled={submitting}>{submitting ? 'Guardando…' : 'Cambiar contraseña'}</button>
        </form>
      </section>
    </div>
  )
}

// Banner de "proxima clase" para el instructor: lo primero que ve al
// entrar, bien llamativo, con cuenta regresiva y boton directo a la
// lista de asistencia (sin pasar por grupo -> temario).
// Fecha local (no UTC: a las 19:00 de Lima en UTC ya es el dia siguiente).
function localTodayIso() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function classActualDate(scheduledOn) {
  const today = localTodayIso()
  const day = scheduledOn ? String(scheduledOn).slice(0, 10) : ''
  return day && day <= today ? day : today
}

function NextClassBanner({ session, onOpenAttendance }) {
  const { token } = session
  const { items: topics } = useList('/api/my/topics', token)
  const [, forceTick] = useState(0)

  const todayIso = localTodayIso()
  const next = useMemo(() => {
    return topics
      .filter((t) => t.scheduled_on && t.scheduled_on >= todayIso && t.status_code !== 'completed' && t.status_code !== 'cancelled')
      .slice()
      .sort((a, b) => a.scheduled_on.localeCompare(b.scheduled_on))[0] || null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topics])

  const { items: scheduleDays } = useList(next ? `/api/groups/${next.group_id}/schedule-days` : '', token)

  // Refresca la cuenta regresiva cada minuto mientras el banner esta montado.
  useEffect(() => {
    const id = setInterval(() => forceTick((n) => n + 1), 60000)
    return () => clearInterval(id)
  }, [])

  if (!next) return null
  return <NextClassBannerCard session={session} next={next} todayIso={todayIso} scheduleDays={scheduleDays} onOpenAttendance={onOpenAttendance} />
}

// Tarjeta de la proxima clase del profesor: cuenta regresiva, unirse a la
// reunion (o agregar su link) y abrir la lista de asistencia.
function NextClassBannerCard({ session, next, todayIso, scheduleDays, onOpenAttendance }) {
  const [meetingUrl, setMeetingUrl] = useState(null)
  const [classOpen, setClassOpen] = useState(false)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    apiRequest(`/api/topics/${next.id}/class`, { token: session.token }).then(({ data }) => setMeetingUrl(data.meetingUrl || null)).catch(() => {})
  }, [next.id, session.token, version])

  const weekday = new Date(`${next.scheduled_on}T00:00:00Z`).getUTCDay()
  // Una clase reprogramada tiene su propia hora.
  const timeBlock = next.class_start ? { start_time: next.class_start, end_time: next.class_end } : scheduleDays.find((d) => d.weekday === weekday)
  const daysUntil = Math.round((new Date(`${next.scheduled_on}T00:00:00Z`) - new Date(`${todayIso}T00:00:00Z`)) / 86400000)
  const whenLabel = daysUntil === 0 ? 'Hoy' : daysUntil === 1 ? 'Mañana' : `En ${daysUntil} días`

  let countdownLabel = null
  if (timeBlock) {
    const [h, m] = timeBlock.start_time.split(':').map(Number)
    const classDate = new Date(`${next.scheduled_on}T00:00:00`)
    classDate.setHours(h, m, 0, 0)
    const diffMs = classDate - new Date()
    if (diffMs > 0) {
      const hours = Math.floor(diffMs / 3600000)
      const mins = Math.round((diffMs % 3600000) / 60000)
      countdownLabel = hours > 0 ? `Faltan ${hours}h ${mins}min` : `Faltan ${mins} min`
    } else {
      const [eh, em] = (timeBlock.end_time || timeBlock.start_time).split(':').map(Number)
      const classEnd = new Date(classDate)
      classEnd.setHours(eh, em, 0, 0)
      countdownLabel = new Date() >= classEnd ? 'Terminó · marca si completaste el tema' : 'En curso'
    }
  }

  return (
    <>
    <section className="panel next-class-banner">
      <div className="next-class-tag">{whenLabel}</div>
      <h2>{next.title}</h2>
      <p className="next-class-sub">{next.component_name} · {next.program_name}</p>
      <div className="next-class-meta">
        <span>📅 {next.scheduled_on}</span>
        {timeBlock && <span>🕒 {timeBlock.start_time.slice(0, 5)}–{timeBlock.end_time.slice(0, 5)}</span>}
        <span>👥 {next.enrolled_students} alumno(s)</span>
        {countdownLabel && <span className="next-class-countdown">⏳ {countdownLabel}</span>}
      </div>
      <div className="next-class-actions">
        {meetingUrl ? <JoinButton url={meetingUrl} /> : <button type="button" className="secondary next-class-add" onClick={() => setClassOpen(true)}>Agregar link de la reunión</button>}
        <button className="primary" onClick={() => onOpenAttendance(next)}>Ver lista de asistencia</button>
        {meetingUrl && <button type="button" className="text-button next-class-edit" onClick={() => setClassOpen(true)}>Clase y materiales</button>}
        <RescheduleButton session={session} topicId={next.id} className="secondary next-class-add" label="No puedo dar esta clase" onDone={() => window.location.reload()} />
      </div>
    </section>
    {classOpen && (
      <Modal title={next.title} onClose={() => { setClassOpen(false); setVersion((v) => v + 1) }} wide>
        <ClassroomPanel session={session} topic={{ id: next.id, title: next.title }} />
      </Modal>
    )}
    </>
  )
}

export function RealDashboard({ session, navigate }) {
  const { token, profile } = session
  const isStudent = profile.roleCode === 'student'
  const { items: agenda, error: agendaError, loading: agendaLoading } = useList('/api/me/agenda', token)
  const [metrics, setMetrics] = useState(null)
  const [metricsError, setMetricsError] = useState('')
  const [selectedTopic, setSelectedTopic] = useState(null)
  // Mismo destino que el resto de la app: la seccion Asistencia con la clase abierta.
  const openAttendance = (groupId, topicId, fallback) => (navigate && groupId ? navigate('Asistencia', { groupId, topicId }) : setSelectedTopic(fallback || { id: topicId }))

  useEffect(() => {
    let cancelled = false
    apiRequest('/api/me/metrics', { token })
      .then((res) => { if (!cancelled) setMetrics(res.data) })
      .catch((err) => { if (!cancelled) setMetricsError(err.message) })
    return () => { cancelled = true }
  }, [token])

  if (selectedTopic) {
    return <InstructorAttendancePanel session={session} topic={selectedTopic} onBack={() => setSelectedTopic(null)} />
  }

  const attendanceRate = metrics?.group_attendance_rate
  const attendanceClass = attendanceRate == null ? '' : attendanceRate >= 85 ? 'metric-good' : attendanceRate >= 70 ? 'metric-warning' : 'metric-danger'
  const delayedCount = metrics?.delayed_topics
  const delayedClass = delayedCount == null ? '' : delayedCount === 0 ? 'metric-good' : delayedCount <= 2 ? 'metric-warning' : 'metric-danger'

  return (
    <div className="admin-wrap">
      {!isStudent && <NextClassBanner session={session} onOpenAttendance={(t) => openAttendance(t.group_id, t.id, t)} />}
      <section className="panel">
        <h3>Hola, {profile.fullName}</h3>
        <ErrorNote message={metricsError} />
        <div className="metrics">
          {isStudent ? (
            <>
              <article className="metric"><div className="metric-head"><span>Asistencia</span></div><strong>{metrics?.attendance_rate ?? '—'}%</strong></article>
              <article className="metric"><div className="metric-head"><span>Temas pendientes</span></div><strong>{metrics?.topics_pending ?? '—'}</strong></article>
              <article className="metric"><div className="metric-head"><span>Avance del programa</span></div><strong>{metrics?.program_progress_pct ?? '—'}%</strong></article>
            </>
          ) : (
            <>
              <article className="metric metric-accent-blue">
                <div className="metric-head-icon"><Calendar size={16} /><span>Clases esta semana</span></div>
                <strong>{metrics?.classes_this_week ?? '—'}</strong>
              </article>
              <article className={`metric ${attendanceClass}`}>
                <div className="metric-head-icon"><UsersIcon size={16} /><span>Asistencia del grupo</span></div>
                <strong>{metrics?.group_attendance_rate ?? '—'}%</strong>
              </article>
              <article className={`metric ${delayedClass}`}>
                <div className="metric-head-icon"><AlertTriangle size={16} /><span>Temas atrasados</span></div>
                <strong>{metrics?.delayed_topics ?? '—'}</strong>
              </article>
            </>
          )}
        </div>
      </section>
      <section className="panel">
        <h3>{isStudent ? 'Próximas sesiones' : 'Tu agenda'}</h3>
        <ErrorNote message={agendaError} />
        {agendaLoading ? <p className="muted">Cargando…</p> : agenda.length === 0 ? <p className="muted">No hay temas programados próximamente.</p> : isStudent ? (
          <div className="table-fit">
          <table className="admin-table">
            <thead><tr><th>Tema</th><th>Fecha</th><th>Componente</th><th>Instructor</th></tr></thead>
            <tbody>
              {agenda.map((t) => (
                <tr key={t.topic_id}>
                  <td>{t.title}</td>
                  <td>{t.scheduled_on}</td>
                  <td>{t.component_name} · {t.program_name}</td>
                  <td>{t.instructor_name || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : (
          <div className="agenda-card-list">
            {agenda.map((t) => (
              <button
                type="button"
                key={t.topic_id}
                className="agenda-card"
                onClick={() => (isStudent ? navigate?.('Mi horario') : openAttendance(t.group_id, t.topic_id, { id: t.topic_id, title: t.title, scheduled_on: t.scheduled_on, status_code: t.status_code }))}
              >
                <div className="agenda-card-date"><Calendar size={14} /><span>{t.scheduled_on}</span></div>
                <div className="agenda-card-body">
                  <strong>{t.title}</strong>
                  <small>{t.component_name} · {t.program_name}</small>
                </div>
                <div className="agenda-card-side">
                  <span className="agenda-card-count"><UsersIcon size={13} /> {t.enrolled_students}</span>
                  <ArrowRight size={16} />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
