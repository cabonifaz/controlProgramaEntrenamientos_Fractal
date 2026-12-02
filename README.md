# Control Programa de Entrenamientos

## Entornos

- `main`: producción, base de datos `controlProgramaEntrenamientos`.
- `staging`: preproducción, base de datos `controlProgramaEntrenamientos_staging`.

Las credenciales y cadenas de conexión deben configurarse mediante variables de entorno o secretos del entorno. No deben almacenarse en el repositorio.

## Arquitectura acordada

- Monolito JavaScript: React para la interfaz y Node/Express para la API.
- MySQL como persistencia, con una base por entorno.
- Las reglas de negocio y las consultas viven en procedimientos almacenados; la API solo valida la sesión, autoriza y orquesta llamadas a SP.
- Los catálogos configurables se administran mediante un maestro de maestros, evitando enums rígidos para estados, roles, tipos y motivos.
- Las tablas de negocio deben incluir auditoría: `created_at`, `created_by`, `updated_at`, `updated_by`, `deleted_at`, `deleted_by` y `is_deleted` cuando aplique.
- El aislamiento multi-tenant se aplica mediante `tenant_id` y procedimientos almacenados con autorización por tenant.
## Integración con el Baúl SSO

La app se integra con el Baúl, el portal corporativo con SSO, mediante OpenID Connect (Authorization Code + PKCE). El usuario se autentica una sola vez en el Baúl y aquí no se le vuelven a pedir credenciales. El rol siempre es el que el usuario tiene en esta app; nunca viene del token. Tampoco se crean usuarios automáticamente.

### Variables de entorno

| Variable | Obligatoria | Qué es |
|---|---|---|
| `SSO_ISSUER_URL` | sí | URL del emisor (issuer) del Baúl, exactamente como aparece en su discovery. Los endpoints se leen de `SSO_ISSUER_URL/.well-known/openid-configuration`. |
| `SSO_CLIENT_ID` | sí | Client ID de esta app en el Baúl. |
| `SSO_CLIENT_SECRET` | sí | Secreto del cliente. Va como secreto de Railway y nunca se versiona. |
| `SSO_REDIRECT_URI` | sí | `https://<dominio>/auth/sso/callback` |
| `SSO_POST_LOGOUT_URI` | sí | Adónde vuelve el usuario tras cerrar sesión en el Baúl (normalmente el inicio del Baúl). |
| `SSO_SERVICE_AUDIENCE` | para `/api/sso/access` | Audiencia (`aud`) del token de servicio con que el Baúl consulta accesos. |
| `LEGACY_LOGIN_ENABLED` | no (`false`) | Con el SSO activo, `true` deja el login con contraseña solo para administradores, como respaldo de emergencia. |
| `SSO_SUPERADMIN_TENANT_ID` | no | `tenant_id` del Baúl con el que pueden entrar los super admin, que en esta app no tienen tenant. Sin definir, el super admin no entra por SSO. |
| `SSO_TOKEN_AUTH_METHOD` | no | `client_secret_basic` (por defecto) o `client_secret_post`. Si el Baúl rechaza el canje del código con `invalid_client` y el id o el secreto tienen caracteres especiales, prueba `client_secret_post`. |
| `SSO_SCOPE` | no | Por defecto, `openid email profile`. |

### Cuándo se activa

- **SSO activo:** las cinco variables obligatorias están presentes y el discovery del Baúl respondió bien. Si el Baúl no responde al arrancar, el servidor reintenta cada minuto.
- **SSO no activo:** el login con contraseña funciona como siempre para todos. Así se mantiene el acceso mientras el Baúl no esté configurado.
- **SSO activo con `LEGACY_LOGIN_ENABLED=false`:** no hay login con contraseña.
- **SSO activo con `LEGACY_LOGIN_ENABLED=true`:** solo los administradores (super_admin y tenant_admin) entran con contraseña, desde `/acceso-admin` o `/t/<slug>`.

### Vincular tenants y usuarios

1. **Tenants:** en **Tenants → ID en el Baúl**, el super admin escribe para cada tenant el `tenant_id` que envía el Baúl. Sin ese dato, los usuarios de ese tenant reciben "No tienes acceso".
2. **Usuarios:** se siguen creando en esta app, con su rol. En el primer ingreso se buscan por `sso_subject` y, si no se encuentra, por correo dentro del tenant del token. Entonces se guarda el `sub` en `users.sso_subject` y los ingresos siguientes lo encuentran aunque cambie el correo.

### Valores a registrar en el Baúl

| Dato | Staging | Producción |
|---|---|---|
| Redirect URI | `https://controlprogramaentrenamientosfractal-staging.up.railway.app/auth/sso/callback` | `https://controlprogramaentrenamientosfractal-production.up.railway.app/auth/sso/callback` |
| URL de inicio (login iniciado por el Baúl) | `https://controlprogramaentrenamientosfractal-staging.up.railway.app/auth/sso/login` | `https://controlprogramaentrenamientosfractal-production.up.railway.app/auth/sso/login` |
| URL de cierre de sesión de la app | `https://controlprogramaentrenamientosfractal-staging.up.railway.app/auth/sso/logout` | `https://controlprogramaentrenamientosfractal-production.up.railway.app/auth/sso/logout` |
| Post-logout redirect URI permitida | la que pongas en `SSO_POST_LOGOUT_URI` | la que pongas en `SSO_POST_LOGOUT_URI` |
| URL de acceso (consulta servidor a servidor) | `https://controlprogramaentrenamientosfractal-staging.up.railway.app/api/sso/access` | `https://controlprogramaentrenamientosfractal-production.up.railway.app/api/sso/access` |
| Tipo de cliente / flujo | confidencial, Authorization Code + PKCE (S256) | igual |
| Scopes | `openid email profile` | igual |
| Claims requeridos en el id_token | `sub`, `email` y `tenant_id` | igual |

### Rutas

| Ruta | Para qué |
|---|---|
| `GET /auth/sso/login?returnTo=/ruta` | Inicia el ingreso: redirige al Baúl con `state`, `nonce` y PKCE S256. `returnTo` solo acepta rutas internas. |
| `GET /auth/sso/callback` | Valida el `state`, canjea el código y valida el id_token: firma por JWKS, `iss`, `aud`, `exp` y `nonce`. Después crea la sesión local. |
| `GET` o `POST /auth/sso/logout` | Borra la sesión local y redirige al `end_session_endpoint` del Baúl con `id_token_hint` y `post_logout_redirect_uri`. |
| `GET /api/sso/access?email=…&tenant_id=…` | Consulta del Baúl con `Authorization: Bearer <token de servicio>`. Responde `{"exists", "active", "role"}`. |
| `GET /api/auth/config` | Pública. Indica a la pantalla si el SSO está activo y qué política de login con contraseña aplica. |

### Sesión y seguridad

- **Sesión:** se guarda en el servidor (tabla `user_sessions`, solo el SHA-256 del identificador). En el navegador solo hay una cookie `__Host-fractal_sid` (HttpOnly, Secure, SameSite=Lax) que vence a las 8 horas. El navegador no guarda tokens.
- **Validez:** el ID de sesión se regenera en cada ingreso. La sesión deja de valer si el usuario o su tenant se desactivan, o si cambia su rol.
- **Cabeceras:** CSP, HSTS, `X-Frame-Options: DENY` (el material didáctico usa `SAMEORIGIN` porque se muestra en un iframe de la app), `nosniff` y `Referrer-Policy`.
- **Peticiones desde otros sitios:** se rechazan los métodos que cambian datos si el `Origin` es ajeno.
- **Eventos de seguridad:** se registran en el log como JSON con `"level":"security"`: ingreso correcto, 403 por acceso y token inválido. Nunca incluyen tokens ni correos.

### Cómo probar en local

```bash
npm test             # pruebas del SSO con un SSO falso local (no necesita base de datos)
RUN_DB_TESTS=1 npm run test:db   # procedimientos del SSO contra la base de staging (crea y borra datos @example.com)
npm run lint
npm run audit:deps
```

Para probarlo a mano con un SSO real de desarrollo, por ejemplo Keycloak en `http://localhost:8080`:

1. Crea en el SSO un cliente confidencial con la redirect URI `http://localhost:3000/auth/sso/callback` y un mapper que agregue el claim `tenant_id`.
2. En `.env` pon las variables `SSO_*`, apuntando a `http://localhost:…`; HTTP sin TLS solo se permite para emisores localhost.
3. Ejecuta `npm run build && NODE_ENV=production npm start` y abre `http://localhost:3000`.
4. En **Tenants → ID en el Baúl**, escribe el `tenant_id` que envía tu SSO.

Guía para usuarios: [docs/guias/acceso/ingresar-desde-el-baul.md](docs/guias/acceso/ingresar-desde-el-baul.md). Manual: [docs/manuales/acceso.md](docs/manuales/acceso.md).
