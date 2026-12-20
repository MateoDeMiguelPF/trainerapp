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
      afterLogin();
    };
  }

  let resolveReady; const ready = new Promise((r) => (resolveReady = r)); let started = false;
  async function afterLogin() {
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
    hideAuth();
    if (!started) { started = true; resolveReady(); } else location.reload();
  }
  async function signOut() { await sb.auth.signOut(); try { localStorage.removeItem('myCode'); } catch (e) {} location.hash = ''; location.reload(); }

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
        if (opts?.merge) { local(col, id, merge(prev || {}, d)); const { error } = await sb.rpc('doc_merge', { c: col, i: id, patch: d }); if (error) { local(col, id, prev); fail(error); } return; }
        local(col, id, d);
        const { error } = await sb.from('docs').upsert({ col, id, data: d, updated_at: new Date().toISOString() });
        if (error) { local(col, id, prev); fail(error); }
      },
      async update(patch) {
        const prev = cache[col]?.get(id); const d = plain(patch);
        local(col, id, merge(prev || {}, d));
        const { error } = await sb.rpc('doc_merge', { c: col, i: id, patch: d });
        if (error) { local(col, id, prev); fail(error); }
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

  const NS = { db, user, assets, downloads };
  window.claude = Object.freeze({ use: async (name) => { await ready; return NS[name] || null; } });
  window.TA = Object.freeze({ signOut, sb, get role() { return profile?.role; }, get code() { return profile?.client_code; } });
})();
