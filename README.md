# TrainerApp web (fuera de Claude)

Misma app que el artifact de Claude, conectada a Supabase (login, base de datos, videos) y publicada en Cloudflare (Workers con archivos estáticos, carpeta public/).

## Archivos
- `build.py`: genera `public/index.html` a partir de `/mnt/project-files/app/index.html` (la app de Claude). Volver a correrlo después de cada cambio en la app.
- `shim.js`: capa que imita `claude.use('db'|'user'|'assets'|'downloads')` sobre Supabase, más las pantallas de acceso (entrar, crear cuenta, olvidé contraseña, código de cliente).
- `config.js`: URL del proyecto y clave anon (pública). Nunca la service_role.
- `schema.sql`: tablas `profiles` y `docs`, reglas de seguridad (RLS), fusión profunda para `update`, tiempo real y bucket `videos`.
- `videos/<id>.mp4`: videos pasados desde la versión de Claude (se sirven como archivos estáticos).
- `manifest.webmanifest`, `icon-*.png`: para instalar en el celular.

## Puesta en marcha
1. Supabase → SQL Editor → pegar `schema.sql` → Run.
2. Supabase → Authentication → URL Configuration: Site URL = dirección de Cloudflare (Workers con archivos estáticos, carpeta public/).
3. Completar `config.js`.
4. Cloudflare (Workers con archivos estáticos, carpeta public/): conectar el repositorio, sin comando de build, carpeta de salida = raíz.
5. Entrar a la web y **crear la cuenta del entrenador primero** (la primera cuenta queda como entrenador).
6. En la app vieja: Inicio → Copia de seguridad → "⬇️ Copia completa". En la nueva: Inicio → "⬆️ Restaurar copia".
7. Cada cliente crea su cuenta y pone su código de 6 letras; sus registros anteriores pasan a su cuenta.

## Reglas de acceso
- Entrenador: todo.
- Cliente: su ficha, sus planes, su cuenta de pagos (acct), su chat y respuestas, biblioteca, mensajes para todos o para él; escribe solo su propio registro (logs/<su id>) con su código.
- Diagnóstico, finanzas, evaluaciones y plantillas: solo entrenador.

## Avisos al celular (Web Push)
- `src/worker.js`: el Worker de Cloudflare sirve `public/` y atiende `POST /api/push` (cifra y firma los avisos con WebCrypto, sin dependencias).
- Supabase decide a quién se puede avisar (`push_targets` en `schema.sql`): un cliente solo al entrenador; el entrenador a sus clientes.
- `public/sw.js` muestra el aviso; `public/shim.js` pide permiso y detecta qué escritura merece aviso.
- La clave privada va como **Secret** `VAPID_PRIVATE` en Cloudflare (Workers → trainerapp → Settings → Variables and Secrets). La pública está en `wrangler.jsonc` y `public/config.js`.
- En iPhone los avisos funcionan solo con la app agregada a la pantalla de inicio (iOS 16.4 o más nuevo).
