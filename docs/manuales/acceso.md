# Manual de acceso por SSO (el Baúl)

Este manual explica cómo funciona el ingreso a **Fractal Training OS** con el SSO corporativo del Baúl: quién puede entrar, con qué rol, qué significa cada mensaje y qué hacer ante cada error.

La guía paso a paso para el usuario final está en [Cómo ingresar desde el Baúl](../guias/acceso/ingresar-desde-el-baul.md).

## Cómo funciona

- **Una sola autenticación.** El Baúl valida al usuario. Fractal Training OS confía en esa validación y no vuelve a pedir credenciales.
- **El acceso se decide aquí.** Estar en el Baúl no basta: la persona debe existir en Fractal Training OS, estar activa y pertenecer al mismo tenant que indica el Baúl.
- **El rol es el de esta app.** Alumno, instructor, administrador de tenant o super admin se definen en Fractal Training OS. El Baúl no puede cambiar el rol de nadie.
- **No hay altas automáticas.** Si alguien entra por el Baúl y no tiene cuenta aquí, recibe "No tienes acceso a esta aplicación" y no se crea nada.

## Roles

| Rol en la app | Qué ve al entrar | Quién lo asigna |
|---|---|---|
| Alumno | Su horario, sus temas, cursos, asistencia y permisos | Administrador del tenant |
| Instructor | Sus clases, temarios, asistencia, alumnos y disponibilidad | Administrador del tenant |
| Administrador de tenant | La gestión completa de su organización | Super admin |
| Super admin | Todos los tenants | Otro super admin |

Si se cambia el rol de una persona, su sesión abierta se cierra y, al volver a entrar, ve el menú del rol nuevo.

## Tareas del administrador

### Vincular un tenant con el Baúl (super admin)

1. Ve a **Tenants**.
2. En la columna **ID en el Baúl**, escribe el identificador del tenant que envía el Baúl (el claim `tenant_id`). Pídelo a quien administra el Baúl.
3. Pulsa **Guardar**.

Hasta que se haga esto, nadie de ese tenant puede entrar por el Baúl. Cada ID se puede usar en un solo tenant.

### Dar acceso a una persona

1. En **Usuarios**, crea a la persona con su rol y **el mismo correo que usa en el Baúl**.
2. Listo. En su primer ingreso, la app la reconoce por el correo y su tenant y la vincula a su identidad del Baúl.
3. Desde entonces se la reconoce por esa identidad, aunque cambie su correo en el Baúl.

### Quitar el acceso

- **Desactiva** al usuario en **Usuarios**: su sesión abierta deja de valer de inmediato y ya no puede entrar.
- Desactivar el tenant quita el acceso a todas sus personas.

## Mensajes y errores

| Mensaje | Qué significa | Qué hacer |
|---|---|---|
| **No tienes acceso a esta aplicación** (botón "Volver al Baúl") | La persona no tiene cuenta aquí, está inactiva, su tenant no coincide con el del Baúl o el tenant no tiene "ID en el Baúl". | Revisa en **Usuarios** que exista, esté activa y use el mismo correo del Baúl. Revisa en **Tenants** el "ID en el Baúl". |
| **No pudimos completar tu ingreso** (botones "Intentar de nuevo" y "Volver al Baúl") | El ingreso se interrumpió o venció (más de 10 minutos), o la respuesta del Baúl no pasó las validaciones de seguridad. | Intentar de nuevo. Si se repite para todos, revisa la configuración del SSO (ver "Para soporte técnico"). |
| **El ingreso por el Baúl no está disponible** | La app no pudo conectar con el Baúl. | Esperar unos minutos. Si sigue, avisa a quien administra el Baúl. |
| **El ingreso con contraseña es solo para administradores** | Está activo el respaldo de emergencia y quien intentó entrar no es administrador. | Entrar desde el Baúl. |
| **El ingreso con contraseña está desactivado** | El SSO está activo y no hay respaldo de emergencia. | Entrar desde el Baúl. |
| **Tu acceso es por el Baúl: no necesitas crear una contraseña** | Se abrió una invitación con el SSO activo. | Pulsar "Entrar desde el Baúl". |

## Sesión

- La sesión dura como máximo **8 horas**. Después hay que volver a entrar desde el Baúl.
- **Cerrar sesión** en la app también cierra la sesión en el Baúl.
- La sesión se guarda en el servidor. El navegador solo tiene una cookie protegida y ningún dato de acceso que otra página pueda leer.

## Acceso de emergencia (login con contraseña)

Mientras el Baúl no esté configurado, todos siguen entrando con correo y contraseña, como siempre.

Con el Baúl ya funcionando, el login con contraseña se apaga. Solo puede quedar como **respaldo de emergencia para administradores** si el equipo técnico activa `LEGACY_LOGIN_ENABLED=true`:

1. El administrador entra a `https://<dominio>/acceso-admin`.
2. Ingresa su correo y su contraseña de Fractal Training OS.
3. Instructores y alumnos no pueden usar esta vía.

## Preguntas frecuentes

**¿Tengo que crear una contraseña para Fractal Training OS?**
No. Con el Baúl activo se entra con el usuario del Baúl. Solo los administradores conservan una contraseña, como respaldo de emergencia.

**Entré al Baúl, pero Fractal Training OS dice que no tengo acceso. ¿Por qué?**
Tu cuenta no existe aquí, está inactiva o está en otro tenant. Pide al administrador de tu organización que revise tu usuario y que use el mismo correo del Baúl.

**Me cambiaron de rol y sigo viendo el menú anterior.**
Al cambiar el rol se cierra tu sesión. Vuelve a entrar desde el Baúl y verás el menú nuevo.

**Cambié mi correo en el Baúl. ¿Pierdo el acceso?**
No. Después de tu primer ingreso, la app te reconoce por tu identidad del Baúl, no por el correo.

**Abrí un enlace de una clase y me pidió entrar al Baúl.**
Es normal si no tenías la sesión abierta. Después de entrar, te lleva a la página del enlace.

**¿Un profesor que también cursa como alumno puede usar el "Modo alumno"?**
Sí. Funciona igual que antes, dentro de la misma sesión.

## Para soporte técnico

- **Eventos de seguridad:** quedan en los logs del servidor como líneas JSON con `"level":"security"`. Los nombres de evento son `login_success`, `sso_access_denied` (con su `reason`: `not_found`, `tenant_mismatch`, `inactive`, `subject_conflict`, `missing_tenant_claim`, `email_unverified`), `sso_token_invalid`, `sso_service_token_invalid`, `csrf_blocked` y `legacy_login_blocked`. Nunca incluyen tokens ni correos.
- **Auditoría:** cada intento de ingreso también queda en la tabla `login_audit`, con el motivo `sso_<reason>`.
- **Configuración:** la configuración técnica y los valores para registrar en el Baúl están en el [README](../../README.md#integración-con-el-baúl-sso).
