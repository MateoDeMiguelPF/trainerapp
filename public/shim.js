/* TrainerApp · capa que conecta la app con Supabase (login, base de datos, videos y descargas).
   Imita la API que la app usaba dentro de Claude: claude.use('db'|'user'|'assets'|'downloads'). */
(function () {
  const CFG = window.TA_CONFIG || {};
  const sb = window.supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let session = null, profile = null;

  /* ---------- pantalla de acceso ---------- */
  const css = `#taAuth{position:fixed;inset:0;z-index:50;background:#0b0d0c;color:#fff;display:grid;place-items:center;padding:20px;font-family:inherit}
  #taAuth form{width:100%;max-width:380px;display:flex;flex-direction:column;gap:10px}
  #taAuth h1{font-size:34px;margin:0 0 6px;letter-spacing:.5px}#taAuth h1 span{color:#1fd65f}
  #taAuth p{margin:0;color:#c9cfcb;line-height:1.4}#taAuth label{font-size:14px;color:#c9cfcb}
  #taAuth input{min-height:48px;border-radius:12px;border:1px solid #3a403c;background:#151816;color:#fff;padding:0 14px;font-size:16px}
  #taAuth button{min-height:50px;border-radius:12px;border:0;font-size:17px;font-weight:700;cursor:pointer}
  #taAuth .pri{background:#1fd65f;color:#000}#taAuth .lnk{background:transparent;color:#1fd65f;min-height:40px;font-weight:600}
  #taAuth .err{color:#ff8a80;min-height:20px;font-size:14px}#taAuth .ok{color:#9be7b4;font-size:14px}`;
  function authScreen(html) {
    let el = $('#taAuth');
    if (!el) { const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st); el = document.createElement('div'); el.id = 'taAuth'; document.body.appendChild(el); }
    el.innerHTML = html; el.hidden = false;
    return el;
  }
  const hideAuth = () => { const el = $('#taAuth'); if (el) el.remove(); };
  const brand = '<h1>Trainer<span>App</span></h1>';
  const msgOf = (e) => {
    const m = String(e?.message || e || '');
    if (/Invalid login/i.test(m)) return 'Email o contraseña incorrectos.';
    if (/already registered/i.test(m)) return 'Ese email ya tiene cuenta. Entra con tu contraseña.';
    if (/Password should be/i.test(m)) return 'La contraseña debe tener al menos 6 caracteres.';
    if (/Email not confirmed/i.test(m)) return 'Primero confirma tu email: revisa tu correo.';
    return m || 'Algo salió mal. Prueba de nuevo.';
  };

  function showLogin(mode, note) {
    const reg = mode === 'reg', rec = mode === 'rec';
    const el = authScreen(`<form id="taF">${brand}
      <p>${rec ? 'Te mandamos un email para crear una contraseña nueva.' : reg ? 'Crea tu cuenta. Después vas a ingresar el código que te dio tu entrenador.' : 'Entra con tu email y contraseña.'}</p>
      <label for="taE">Email</label><input id="taE" type="email" autocomplete="email" required>
      ${rec ? '' : `<label for="taP">Contraseña</label><input id="taP" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" minlength="6" required>`}
      <div class="err" id="taErr" role="alert"></div>${note ? `<div class="ok">${esc(note)}</div>` : ''}
      <button class="pri" type="submit">${rec ? 'Enviar email' : reg ? 'Crear cuenta' : 'Entrar'}</button>
      ${reg || rec ? '<button class="lnk" type="button" data-m="in">Ya tengo cuenta: entrar</button>' : '<button class="lnk" type="button" data-m="reg">Soy nuevo: crear cuenta</button><button class="lnk" type="button" data-m="rec">Olvidé mi contraseña</button>'}
    </form>`);
    el.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => showLogin(b.dataset.m)));
    el.querySelector('#taF').onsubmit = async (ev) => {
      ev.preventDefault();
      const email = $('#taE').value.trim(), pw = $('#taP')?.value || '', err = $('#taErr'), btn = ev.target.querySelector('.pri');
      err.textContent = ''; btn.disabled = true;
      try {
        if (rec) {
          const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
          if (error) throw error;
          showLogin('in', 'Listo: revisa tu correo para crear la contraseña nueva.');
          return;
        }
        const { data, error } = reg ? await sb.auth.signUp({ email, password: pw }) : await sb.auth.signInWithPassword({ email, password: pw });
        if (error) throw error;
        if (reg && !data.session) { showLogin('in', 'Te mandamos un email para confirmar tu cuenta. Confírmala y después entra.'); return; }
      } catch (e) { err.textContent = msgOf(e); btn.disabled = false; }
    };
  }

  function showNewPassword() {
    const el = authScreen(`<form id="taF">${brand}<p>Escribe tu contraseña nueva.</p>
      <label for="taP">Contraseña nueva</label><input id="taP" type="password" autocomplete="new-password" minlength="6" required>
      <div class="err" id="taErr" role="alert"></div><button class="pri" type="submit">Guardar contraseña</button></form>`);
    el.querySelector('#taF').onsubmit = async (ev) => {
      ev.preventDefault();
      const { error } = await sb.auth.updateUser({ password: $('#taP').value });
      if (error) { $('#taErr').textContent = msgOf(error); return; }
      hideAuth(); afterLogin();
    };
  }

  function showCode() {
    const el = authScreen(`<form id="taF">${brand}<p>Ingresa el código de 6 letras que te dio tu entrenador. Solo se hace una vez.</p>
      <label for="taC">Código</label><input id="taC" autocomplete="off" autocapitalize="characters" maxlength="12" required style="text-transform:uppercase;letter-spacing:3px;font-size:22px;text-align:center">
      <div class="err" id="taErr" role="alert"></div><button class="pri" type="submit">Continuar</button>
      <button class="lnk" type="button" id="taOut">Salir</button></form>`);
    el.querySelector('#taOut').onclick = () => signOut();
    el.querySelector('#taF').onsubmit = async (ev) => {
      ev.preventDefault();
      const { error } = await sb.rpc('claim_code', { code: $('#taC').value });
      if (error) { $('#taErr').textContent = msgOf(error); return; }
      needPhoto = true; afterLogin();
    };
  }

  /* ---------- foto de perfil (selfie) al registrarse ---------- */
  let needPhoto = false;
  function photoData(file) {
    return new Promise((res, rej) => {
      const u = URL.createObjectURL(file), im = new Image();
      im.onload = () => { const n = Math.min(im.naturalWidth, im.naturalHeight), c = document.createElement('canvas'); c.width = c.height = 320; c.getContext('2d').drawImage(im, (im.naturalWidth - n) / 2, (im.naturalHeight - n) / 2, n, n, 0, 0, 320, 320); URL.revokeObjectURL(u); res(c.toDataURL('image/jpeg', 0.82)); };
      im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('img')); };
      im.src = u;
    });
  }
  function showPhoto() {
    let data = null;
    const el = authScreen(`<form id="taF">${brand}<p><b>Tu foto de perfil</b></p><p>Sácate una selfie para que tu entrenador te reconozca. Se ve en tu perfil y en tu pantalla de inicio.</p>
      <div id="taPh" style="width:160px;height:160px;margin:8px auto;border-radius:50%;border:4px solid #1fd65f;background:#151816;display:grid;place-items:center;overflow:hidden;font-size:54px">📸</div>
      <input type="file" id="taCam" accept="image/*" capture="user" hidden><input type="file" id="taGal" accept="image/*" hidden>
      <button class="pri" type="button" id="taShot">📸 Sacar selfie</button><button class="lnk" type="button" id="taPick">Elegir una foto de la galería</button>
      <div class="err" id="taErr" role="alert"></div><button class="pri" type="submit" id="taSave" disabled>Guardar y entrar</button></form>`);
    el.querySelector('#taShot').onclick = () => el.querySelector('#taCam').click();
    el.querySelector('#taPick').onclick = () => el.querySelector('#taGal').click();
    const pick = async (ev) => {
      const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
      try { data = await photoData(f); $('#taPh').innerHTML = `<img src="${data}" alt="Tu foto" style="width:100%;height:100%;object-fit:cover">`; $('#taSave').disabled = false; $('#taShot').textContent = '📸 Sacar otra'; $('#taErr').textContent = ''; }
      catch (e) { $('#taErr').textContent = 'No se pudo leer la foto. Prueba con otra.'; }
    };
    el.querySelector('#taCam').onchange = pick; el.querySelector('#taGal').onchange = pick;
    el.querySelector('#taF').onsubmit = async (ev) => {
      ev.preventDefault(); if (!data) return; const btn = $('#taSave'); btn.disabled = true; btn.textContent = 'Guardando…';
      const { error } = await sb.rpc('doc_merge', { c: 'logs', i: session.user.id, patch: { clientId: profile.client_code, photo: data, photoAt: new Date().toISOString() } });
      if (error) { $('#taErr').textContent = msgOf(error); btn.disabled = false; btn.textContent = 'Guardar y entrar'; return; }
      enterApp();
    };
  }

  let resolveReady; const ready = new Promise((r) => (resolveReady = r)); let started = false;
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('La base de datos no respondió a tiempo.')), ms))]);
  async function afterLogin() {
    try { await withTimeout(loadProfile(), 12000); } catch (e) {
      const el = authScreen(`<form>${brand}<p>No se pudo cargar tu cuenta.</p><p class="err">${esc(e?.message || e)}</p><button class="pri" type="button" id="taRe">Reintentar</button><button class="lnk" type="button" id="taOut">Salir</button></form>`);
      el.querySelector('#taRe').onclick = () => location.reload();
      el.querySelector('#taOut').onclick = () => signOut();
    }
  }
  async function loadProfile() {
    let { data, error } = await sb.from('profiles').select('role,client_code').eq('user_id', session.user.id).maybeSingle();
    if (!error && !data) { const r = await sb.rpc('ensure_profile'); if (!r.error) ({ data, error } = await sb.from('profiles').select('role,client_code').eq('user_id', session.user.id).maybeSingle()); else error = r.error; }
    if (error || !data) {
      const miss = /relation|does not exist|schema cache|function/i.test(error?.message || '');
      const el = authScreen(`<form>${brand}<p>${miss ? 'Falta crear la base de datos: pega el archivo schema.sql en Supabase → SQL Editor y toca Run. Después recarga esta página.' : 'No se pudo cargar tu cuenta. Revisa tu conexión y recarga la página.'}</p><div class="err">${esc(error?.message || '')}</div><button class="lnk" type="button" id="taOut">Salir</button></form>`);
      el.querySelector('#taOut').onclick = () => signOut();
      return;
    }
    profile = data;
    if (profile.role === 'client' && !profile.client_code) { showCode(); return; }
    if (profile.role === 'client') { try { localStorage.setItem('myCode', JSON.stringify(profile.client_code)); } catch (e) {} }
    if (profile.role === 'client' && needPhoto) { needPhoto = false; showPhoto(); return; }
    enterApp();
  }
  function enterApp() {
    hideAuth();
    if (!started) { started = true; resolveReady(); setTimeout(pushInit, 1500); } else location.reload();
  }
  async function signOut() { await withTimeout(pushOff(true), 3000).catch(() => {}); await sb.auth.signOut(); try { localStorage.removeItem('myCode'); } catch (e) {} location.hash = ''; location.reload(); }

  // Importante: no llamar a Supabase dentro de este aviso (se traba); se difiere con setTimeout
  let decided = false;
  sb.auth.onAuthStateChange((ev, s) => {
    setTimeout(() => {
      if (ev === 'PASSWORD_RECOVERY') { decided = true; session = s; showNewPassword(); return; }
      if (ev === 'SIGNED_OUT') { session = null; return; }
      if ((ev === 'INITIAL_SESSION' || ev === 'SIGNED_IN') && !decided) {
        if (/type=recovery/.test(location.hash)) return;
        decided = true;
        if (s) { session = s; afterLogin(); } else showLogin('in');
      }
      if (ev === 'SIGNED_IN' && s && !session) { session = s; afterLogin(); }
    }, 0);
  });
  setTimeout(() => { if (!decided) { decided = true; sb.auth.getSession().then(({ data }) => { if (data.session) { session = data.session; afterLogin(); } else showLogin('in'); }).catch(() => showLogin('in', 'No se pudo conectar. Revisa tu internet.')); } }, 4000);

  /* ---------- base de datos ---------- */
  const deep = (o) => (o && typeof o === 'object' ? Object.freeze(Array.isArray(o) ? o.map(deep) : Object.fromEntries(Object.entries(o).map(([k, v]) => [k, deep(v)]))) : o);
  const merge = (a, b) => { if (!a || typeof a !== 'object' || Array.isArray(a) || !b || typeof b !== 'object' || Array.isArray(b)) return b; const o = { ...a }; for (const k in b) o[k] = merge(a[k], b[k]); return o; };
  const cache = {}; // col -> Map(id -> data)
  const subs = []; // {col, id|null, cb}
  const meta = { fromCache: false, hasPendingWrites: false };
  const snapDoc = (col, id) => { const d = cache[col]?.get(id); return { id, exists: d !== undefined, data: () => (d === undefined ? undefined : deep(d)), metadata: meta }; };
  const snapCol = (col) => { const docs = [...(cache[col] || new Map()).keys()].map((id) => snapDoc(col, id)); return { docs, size: docs.length, empty: !docs.length, metadata: meta, fromCache: false }; };
  const notify = (col, id) => { for (const s of subs) if (s.col === col && (s.id == null || s.id === id)) { try { s.cb(s.id == null ? snapCol(col) : snapDoc(col, s.id)); } catch (e) { console.error(e); } } };
  const loaded = {};
  async function loadCol(col) {
    if (loaded[col]) return loaded[col];
    loaded[col] = (async () => {
      const m = new Map(); let from = 0;
      for (;;) { const { data, error } = await sb.from('docs').select('id,data').eq('col', col).order('id').range(from, from + 999); if (error) { delete loaded[col]; throw error; } data.forEach((r) => m.set(r.id, r.data)); if (data.length < 1000) break; from += 1000; }
      cache[col] = m;
    })();
    return loaded[col];
  }
  async function loadDoc(col, id) {
    if (loaded[col]) { await loaded[col]; return; }
    const { data, error } = await sb.from('docs').select('id,data').eq('col', col).eq('id', id).maybeSingle();
    if (error) throw error;
    cache[col] = cache[col] || new Map();
    if (data) cache[col].set(id, data.data); else cache[col].delete(id);
  }
  let channel = null;
  function live() {
    if (channel) return;
    channel = sb.channel('docs-live').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, (p) => {
      const r = p.eventType === 'DELETE' ? p.old : p.new; if (!r?.col) return;
      cache[r.col] = cache[r.col] || new Map();
      if (p.eventType === 'DELETE') cache[r.col].delete(r.id); else cache[r.col].set(r.id, r.data);
      notify(r.col, r.id);
    }).subscribe((st) => { if (st === 'SUBSCRIBED' && Object.keys(loaded).length) refreshAll(); });
  }
  let refreshing = false;
  async function refreshAll() { if (refreshing) return; refreshing = true; try { for (const col of Object.keys(loaded)) { delete loaded[col]; await loadCol(col); notify(col, null); for (const id of cache[col].keys()) notify(col, id); } } catch (e) {} refreshing = false; }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshAll(); });

  const split = (path) => { const i = path.indexOf('/'); return [path.slice(0, i), path.slice(i + 1)]; };
  const local = (col, id, data) => { cache[col] = cache[col] || new Map(); if (data === undefined) cache[col].delete(id); else cache[col].set(id, data); notify(col, id); };
  const fail = (error) => { const e = new Error(error.message); e.code = /row-level|permission/i.test(error.message) ? 'permission-denied' : 'error'; throw e; };
  const plain = (o) => JSON.parse(JSON.stringify(o ?? {}));

  function docRef(path) {
    const [col, id] = split(path);
    return {
      id, path,
      async get() { await loadDoc(col, id); return snapDoc(col, id); },
      onSnapshot(cb, err) {
        live(); const s = { col, id, cb }; subs.push(s);
        loadDoc(col, id).then(() => cb(snapDoc(col, id))).catch((e) => err && err(e));
        return () => { const i = subs.indexOf(s); if (i >= 0) subs.splice(i, 1); };
      },
      async set(data, opts) {
        const prev = cache[col]?.get(id); const d = plain(data);
        if (opts?.merge) { local(col, id, merge(prev || {}, d)); const { error } = await sb.rpc('doc_merge', { c: col, i: id, patch: d }); if (error) { local(col, id, prev); fail(error); } pushAfter(col, id, prev, merge(prev || {}, d), false); return; }
        local(col, id, d);
        const { error } = await sb.from('docs').upsert({ col, id, data: d, updated_at: new Date().toISOString() });
        if (error) { local(col, id, prev); fail(error); }
        pushAfter(col, id, prev, d, true);
      },
      async update(patch) {
        const prev = cache[col]?.get(id); const d = plain(patch);
        local(col, id, merge(prev || {}, d));
        const { error } = await sb.rpc('doc_merge', { c: col, i: id, patch: d });
        if (error) { local(col, id, prev); fail(error); }
        pushAfter(col, id, prev, merge(prev || {}, d), false);
      },
      async delete() {
        const prev = cache[col]?.get(id); local(col, id, undefined);
        const { error } = await sb.from('docs').delete().eq('col', col).eq('id', id);
        if (error) { local(col, id, prev); fail(error); }
      },
    };
  }
  function colRef(col) {
    return {
      id: col, path: col,
      doc: (id) => docRef(col + '/' + (id || crypto.randomUUID().replace(/-/g, '').slice(0, 20))),
      async get() { await loadCol(col); return snapCol(col); },
      onSnapshot(cb, err) {
        live(); const s = { col, id: null, cb }; subs.push(s);
        loadCol(col).then(() => cb(snapCol(col))).catch((e) => err && err(e));
        return () => { const i = subs.indexOf(s); if (i >= 0) subs.splice(i, 1); };
      },
      async add(data) { const r = this.doc(); await r.set(data); return r; },
    };
  }
  const db = Object.freeze({ collection: colRef, doc: docRef });

  /* ---------- usuario ---------- */
  const user = Object.freeze({
    id: async () => session?.user?.id,
    isOwner: async () => profile?.role === 'trainer',
    canEdit: async () => profile?.role === 'trainer',
    email: async () => session?.user?.email,
  });

  /* ---------- videos ---------- */
  const assets = Object.freeze({
    async upload(file) {
      const ext = (file.name.match(/\.[a-z0-9]+$/i)?.[0] || '.mp4').toLowerCase();
      const id = crypto.randomUUID() + ext;
      const { error } = await sb.storage.from('videos').upload(id, file, { contentType: file.type || 'video/mp4', upsert: false });
      if (error) fail(error);
      return { id };
    },
  });
  window.TA_blob = (id) => {
    id = String(id || '');
    if (/^https:\/\//.test(id)) return id;
    if (/^[0-9a-f]{32}$/.test(id)) return '/videos/' + id + '.mp4'; // videos pasados desde la versión anterior
    return sb.storage.from('videos').getPublicUrl(id).data.publicUrl;
  };

  /* ---------- descargas ---------- */
  const downloads = Object.freeze({
    async save({ filename, data }) {
      const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
      const a = document.createElement('a'); a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 3000);
    },
  });

  /* ---------- avisos al celular ---------- */
  const vapid = window.TA_CONFIG?.vapid;
  const canPush = () => !!vapid && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const keyBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  const LS = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
  let swReg = null;
  async function swReady() { if (swReg) return swReg; if (!('serviceWorker' in navigator)) return null; try { swReg = await navigator.serviceWorker.register('/sw.js'); } catch (e) { swReg = null; } return swReg; }
  async function pushSubscribe() {
    const reg = await swReady(); if (!reg) throw new Error('sw');
    let s = await reg.pushManager.getSubscription();
    if (!s) s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapid) });
    const { error } = await sb.rpc('push_save', { sub: s.toJSON() }); if (error) throw error;
  }
  async function pushOff(silent) {
    try { const reg = await swReady(); const s = await reg?.pushManager.getSubscription(); if (s) { await sb.rpc('push_delete', { p_endpoint: s.endpoint }); await s.unsubscribe(); } } catch (e) {}
    if (!silent) bar(null);
  }
  function bar(html) {
    let b = document.getElementById('taPushBar');
    if (!html) { b?.remove(); return; }
    if (!b) { b = document.createElement('div'); b.id = 'taPushBar'; b.setAttribute('role', 'status'); b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;max-width:520px;margin:0 auto;background:#111614;color:#eef5f0;border:1px solid #1fd65f;border-radius:14px;padding:14px 16px;box-shadow:0 8px 30px rgba(0,0,0,.5);font:15px/1.4 system-ui,sans-serif'; document.body.appendChild(b); }
    b.innerHTML = html;
    b.querySelectorAll('button').forEach((x) => { x.style.cssText = 'min-height:40px;padding:8px 14px;border-radius:10px;border:1px solid #2a332e;background:#1b221e;color:#eef5f0;font:600 14px system-ui,sans-serif;cursor:pointer;margin:10px 8px 0 0'; });
    b.querySelector('[data-p=on]')?.setAttribute('style', b.querySelector('[data-p=on]').getAttribute('style') + ';background:#1fd65f;color:#0b0d0c;border-color:#1fd65f');
    b.querySelector('[data-p=on]')?.addEventListener('click', async () => {
      try { const perm = await Notification.requestPermission(); if (perm !== 'granted') { bar('<b>Los avisos quedaron bloqueados.</b><br>Puedes activarlos desde la configuración del sitio en tu navegador.<br><button data-p=no>Entendido</button>'); return; } await pushSubscribe(); bar('<b>¡Listo! 🔔</b> Te vamos a avisar en este dispositivo.<br><button data-p=no>Cerrar</button>'); setTimeout(() => bar(null), 4000); }
      catch (e) { bar('<b>No se pudieron activar los avisos.</b><br>Prueba de nuevo más tarde.<br><button data-p=no>Cerrar</button>'); }
    });
    b.querySelector('[data-p=later]')?.addEventListener('click', () => { LS.set('taPushLater', String(Date.now())); bar(null); });
    b.querySelector('[data-p=no]')?.addEventListener('click', () => bar(null));
  }
  function pushPrompt(force) {
    const why = profile?.role === 'trainer' ? 'mensajes, dudas, chequeos en rojo y observaciones de tus clientes' : 'mensajes de tu entrenador, respuestas a tus dudas y cambios en tu plan';
    if (isIOS && !standalone()) { bar(`<b>🔔 Avisos en el iPhone</b><br>Para recibir avisos de ${why}, agrega la app a tu pantalla de inicio: toca <b>Compartir</b> ⬆️ y luego <b>Agregar a inicio</b>. Después ábrela desde ese ícono.<br><button data-p=later>Entendido</button>`); return; }
    if (!canPush()) { if (force) bar('<b>Este navegador no admite avisos.</b><br>Prueba con Chrome, Edge o Safari actualizados.<br><button data-p=no>Cerrar</button>'); return; }
    if (Notification.permission === 'denied') { if (force) bar('<b>Los avisos están bloqueados en este navegador.</b><br>Actívalos desde la configuración del sitio (el candado junto a la dirección).<br><button data-p=no>Cerrar</button>'); return; }
    if (Notification.permission === 'granted') { pushSubscribe().then(() => { if (force) { bar('<b>Los avisos ya están activados 🔔</b><br><button data-p=no>Cerrar</button>'); setTimeout(() => bar(null), 4000); } }).catch(() => {}); return; }
    bar(`<b>🔔 ¿Activamos los avisos?</b><br>Te avisamos en este dispositivo de ${why}, aunque tengas la app cerrada.<br><button data-p=on>Activar avisos</button><button data-p=later>Ahora no</button>`);
  }
  async function pushInit() {
    await swReady();
    if (canPush() && Notification.permission === 'granted') { pushSubscribe().catch(() => {}); return; }
    const later = +LS.get('taPushLater') || 0;
    if (Date.now() - later < 7 * 864e5) return;
    pushPrompt(false);
  }

  // Qué escritura merece un aviso
  async function pushSend(to, title, body, url, tag) {
    try {
      const { data } = await sb.auth.getSession(); const tok = data.session?.access_token; if (!tok) return;
      await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ to, title, body, url, tag }) });
    } catch (e) {}
  }
  const short = (t, n = 140) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
  const newKeys = (a, b) => Object.keys(b || {}).filter((k) => !(a && k in a));
  function grown(a, b) { // listas {X:{Y:{list:[...]}}} que sumaron elementos
    const out = [];
    for (const x in b || {}) for (const y in b[x] || {}) { const nl = b[x][y]?.list || [], ol = a?.[x]?.[y]?.list || []; if (nl.length > ol.length) out.push(...nl.slice(ol.length).map((it) => ({ x, y, it }))); }
    return out;
  }
  const monthName = (ym) => { const [y, m] = String(ym).split('-').map(Number); try { return new Date(y, m - 1, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' }); } catch (e) { return ym; } };
  async function pushAfter(col, id, prev, next, replaced) {
    if (window.TA_quiet || !profile || !next) return;
    try {
      if (profile.role === 'client' && col === 'logs') {
        if (!cache.clients?.has(profile.client_code)) await loadDoc('clients', profile.client_code).catch(() => {});
        const name = cache.clients?.get(profile.client_code)?.name || 'Tu cliente';
        for (const P of Object.keys(next.checks || {})) for (const k of newKeys(prev?.checks?.[P], next.checks[P])) {
          const c = next.checks[P][k]; let col2 = null;
          try { const all = []; for (const q in next.checks) for (const r in next.checks[q]) if (next.checks[q][r]?.idx != null) all.push(next.checks[q][r]); col2 = window.light ? window.light(c, all)?.col : null; } catch (e) {}
          if (col2 === 'Rojo') pushSend('trainer', '🔴 Chequeo en rojo: ' + name, `Sueño ${c.sleep ?? '-'}, estrés ${c.stress ?? '-'}, fatiga ${c.fatigue ?? '-'}, dolor ${c.pain ?? '-'}. Habla con tu cliente antes de que entrene.`, '/#bandeja', 'rojo-' + profile.client_code);
        }
        for (const g of grown(prev?.chat, next.chat)) pushSend('trainer', '💬 ' + name, short(g.it?.t), '/#bandeja');
        for (const g of grown(prev?.qa, next.qa)) pushSend('trainer', '❓ Duda de ' + name, short(g.it?.t), '/#bandeja');
        for (const P of Object.keys(next.plans || {})) for (const k of Object.keys(next.plans[P] || {})) {
          const n = String(next.plans[P][k]?.note || '').trim(); const o = String(prev?.plans?.[P]?.[k]?.note || '').trim();
          if (n && n !== o) { const [w, d, e] = k.split('-').map(Number); const ex = cache.plans?.get(P)?.weeks?.[w]?.days?.[d]?.ex?.[e]?.n; pushSend('trainer', '📝 Observación de ' + name, (ex ? ex + ': ' : '') + short(n), '/#bandeja'); }
        }
      }
      if (profile.role === 'trainer') {
        if (col === 'chat') for (const k of newKeys(prev?.items, next.items)) pushSend([id], '💬 Mensaje de tu entrenador', short(next.items[k]?.t), '/');
        if (col === 'ans') for (const k of newKeys(prev?.items, next.items)) pushSend([id], '💬 Tu entrenador respondió tu duda', short(next.items[k]?.t), '/');
        if (col === 'msgs' && !prev && next.text) pushSend(next.to === 'all' ? 'all' : [].concat(next.to || []), '📣 Mensaje de tu entrenador', short(next.text), '/');
        if (col === 'plans' && replaced && JSON.stringify(prev) !== JSON.stringify(next)) {
          const [code, ym] = id.split('__'); const key = 'taPushPlan:' + id; const last = +LS.get(key) || 0;
          if (code && ym && Date.now() - last > 15 * 60e3) { LS.set(key, String(Date.now())); pushSend([code], '📅 Tu plan está listo', `Tu entrenador ${prev ? 'actualizó' : 'cargó'} tu plan de ${monthName(ym)}.`, '/', 'plan-' + id); }
        }
      }
    } catch (e) { console.warn('aviso', e); }
  }

  const NS = { db, user, assets, downloads };
  window.claude = Object.freeze({ use: async (name) => { await ready; return NS[name] || null; } });
  window.TA = Object.freeze({ signOut, sb, pushPrompt: () => pushPrompt(true), pushOff: () => pushOff(false), get role() { return profile?.role; }, get code() { return profile?.client_code; } });
})();
