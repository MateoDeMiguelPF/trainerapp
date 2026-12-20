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
