# CLAUDE.md

Reglas del repositorio para cualquier cambio. Detalle técnico en `README.md`.

## Integración SSO con el Baúl

La app se integra con el Baúl, el portal corporativo multitenant, por OpenID Connect. Todo cambio futuro debe respetar estas reglas:

1. **Configuración solo por variables de entorno.** Nunca se escriben en el código URLs, ids ni secretos del SSO: `SSO_ISSUER_URL`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET`, `SSO_REDIRECT_URI`, `SSO_POST_LOGOUT_URI`, `SSO_SERVICE_AUDIENCE`, `LEGACY_LOGIN_ENABLED` (por defecto `false`) y las opcionales `SSO_SUPERADMIN_TENANT_ID`, `SSO_TOKEN_AUTH_METHOD` y `SSO_SCOPE`. Los endpoints se leen del discovery. Toda variable nueva se agrega a `.env.example`.
2. **Nada de criptografía ni validación de JWT a mano.** El flujo OIDC (PKCE S256, state, nonce, canje del código y validación del id_token por JWKS con `iss`, `aud`, `exp` y `nonce`) lo hace `openid-client`, con `enableNonRepudiationChecks` activado. El token de servicio lo valida `jose` (`jwtVerify` con JWKS remoto, solo algoritmos asimétricos y `exp` obligatorio). No se reemplazan por código propio.
3. **El rol nunca viene del token.** El usuario entra con el rol que tiene en esta app.
4. **No se crean usuarios automáticamente.** Se busca por `users.sso_subject`; si no hay coincidencia, por correo dentro del tenant del claim `tenant_id` (`tenants.sso_tenant_id`), y entonces se guarda el `sub`. Si el usuario no existe, está inactivo o su tenant no coincide, se responde 403 con la pantalla "No tienes acceso a esta aplicación" y el botón "Volver al Baúl".
5. **Sesión local en el servidor.** Se usa la cookie `__Host-fractal_sid` (HttpOnly, Secure, SameSite=Lax), que vence a las 8 horas. El ID se regenera en cada ingreso. **Los tokens nunca van en la URL, los logs, localStorage ni sessionStorage.** El front no guarda credenciales y llama a la API con `credentials: 'same-origin'`.
6. **Login con contraseña.** Si el SSO no está activo (sin configurar, o sin un discovery exitoso), funciona para todos. Con el SSO activo, `LEGACY_LOGIN_ENABLED=true` lo deja solo para administradores (super_admin y tenant_admin) desde `/acceso-admin` o `/t/<slug>`; con `false` no existe. Las invitaciones piden "Entrar desde el Baúl" solo si el SSO está activo.
7. **Rutas protegidas.** Con el SSO activo, toda pantalla sin sesión redirige a `/auth/sso/login?returnTo=<ruta>`, y `returnTo` solo acepta rutas internas (`safeReturnTo`). La API responde 401 `session_required`.
8. **`/api/sso/access`.** Exige Bearer de servicio (firma, `iss`, `aud = SSO_SERVICE_AUDIENCE` y `exp`; si falla, 401), tiene rate limit y valida estrictamente los parámetros (`email` y `tenant_id`, nada más). Responde `{exists, active, role}`, con la misma forma y un tiempo parecido cuando el usuario no existe.
9. **Seguridad (OWASP ASVS nivel 2).**
   - Cabeceras con `helmet`: CSP, HSTS, `X-Frame-Options: DENY`, `nosniff` y `Referrer-Policy`. Solo el material didáctico usa `SAMEORIGIN` / `frame-ancestors 'self'`.
   - Se rechazan los métodos que cambian datos si llegan desde otro origen.
   - Al usuario se le muestran errores genéricos; el detalle va solo al log.
   - Los eventos de seguridad se registran con `securityEvent()` (lista blanca de campos, sin tokens ni correos).
10. **Base de datos.** Todo se hace con procedimientos almacenados: `sp_sso_*`, `sp_session_*` y `sp_tenants_set_sso`. Los cambios de esquema van en migraciones idempotentes `sp_migrate_*` llamadas desde `database/run-schema.js`.
11. **Pruebas obligatorias.** Antes de publicar, `npm run lint` y `npm test` deben pasar. Las pruebas cubren: usuario existente entra con su rol; inexistente y de otro tenant reciben 403; token inválido, vencido o con otra audiencia se rechaza; `/api/sso/access` sin token responde 401. `RUN_DB_TESTS=1 npm run test:db` prueba los procedimientos contra staging.
12. **Documentación.** Si cambia el ingreso, se actualizan `docs/guias/acceso/ingresar-desde-el-baul.md`, `docs/manuales/acceso.md` y la sección "Integración con el Baúl SSO" del README.
