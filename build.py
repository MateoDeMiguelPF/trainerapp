# Genera la versión web de TrainerApp a partir de la app de Claude (/mnt/project-files/app/index.html)
import re, sys
src = open('/mnt/project-files/app/index.html').read()
s = src
def R(a, b, n=1):
    global s
    c = s.count(a)
    assert c == n, (a[:80], c)
    s = s.replace(a, b)

# 1) cabecera: PWA + Supabase + capa de conexión
R('<title>TrainerApp</title>', '''<title>TrainerApp</title>
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#0b0d0c">
<link rel="icon" href="/icon-192.png">
<link rel="apple-touch-icon" href="/icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<script src="/supabase.js"></script>
<script src="/config.js"></script>
<script src="/shim.js"></script>''')
s = re.sub(r'<meta name="claude:search"[^>]*>\n?', '', s)

# 2) videos: URL desde Supabase (o archivo estático para los migrados)
s, n = re.subn(r'/_blob/\$\{encodeURIComponent\(([^)]+?\))\)\}', r'${TA_blob(\1)}', s)
s, n2 = re.subn(r'/_blob/\$\{encodeURIComponent\(([^{}]+?)\)\}', r'${TA_blob(\1)}', s)
assert '/_blob/${' not in s, 'quedó algún /_blob/'

# 3) cliente: "Cerrar sesión" en lugar de "Cambiar código"
R("""(S.asClient?'':`<button data-a="logout" class="sidex">Cambiar código</button>`)""",
  """(S.asClient?'':`<button data-a="pushOn" class="sidex">🔔 Avisos al celular</button><button data-a="signout" class="sidex">Cerrar sesión</button>`)""")
# 4) entrenador: "Cerrar sesión" al final del menú
R("""data-a="toClient" class="${S.view==='client'?'on':''}">Vista cliente</button>`;""",
  """data-a="toClient" class="${S.view==='client'?'on':''}">Vista cliente</button><button data-a="pushOn" class="sidex">🔔 Avisos al celular</button><button data-a="signout" class="sidex">Cerrar sesión</button>`;""")
R("    case 'toClient':", "    case 'signout':if(window.TA)TA.signOut();break;\n    case 'pushOn':if(window.TA)TA.pushPrompt();break;\n    case 'toClient':")

# 5) restaurar copia de seguridad (pasar los datos de la versión anterior)
R("""<button class="sm" data-a="dlBackup">⬇️ Copia completa</button>""",
  """<button class="sm" data-a="dlBackup">⬇️ Copia completa</button><button class="sm ghost" data-a="restore">⬆️ Restaurar copia</button>""")
R('<input type="file" id="vidFile"', '<input type="file" id="restoreFile" accept="application/json,.json" hidden>\n<input type="file" id="vidFile"')
R("    case 'signout':", "    case 'restore':$('#restoreFile').click();break;\n    case 'signout':")
R("$('#vidFile').addEventListener('change',async ev=>{", r"""$('#restoreFile').addEventListener('change',async ev=>{
  const f=ev.target.files[0];ev.target.value='';if(!f||!db)return;
  let o;try{o=JSON.parse(await f.text())}catch(e){flash('Ese archivo no es una copia de TrainerApp.',1);return}
  if(o?.app!=='TrainerApp'){flash('Ese archivo no es una copia de TrainerApp.',1);return}
  const W=[];const put=(col,id,data)=>{if(id&&data)W.push([col,String(id),data])};
  const strip=x=>{const {id,...r}=x||{};return r};
  (o.clients||[]).forEach(x=>put('clients',x.id,strip(x)));
  Object.entries(o.plans||{}).forEach(([k,v])=>put('plans',k,v));
  (o.library||[]).forEach(x=>put('library',x.id,strip(x)));
  (o.templates||[]).forEach(x=>put('tpl',x.id,strip(x)));
  Object.entries(o.diag||{}).forEach(([k,v])=>put('diag',k,v));
  (o.fin||[]).forEach(x=>put('fin',x.id,strip(x)));
  (o.evals||[]).forEach(x=>put('eval',x.id,strip(x)));
  (o.msgs||[]).forEach(x=>put('msgs',x.id,strip(x)));
  Object.entries(o.chat||{}).forEach(([k,v])=>put('chat',k,v));
  Object.entries(o.answers||{}).forEach(([k,v])=>put('ans',k,v));
  (o.logs||[]).forEach((x,i)=>{if(x?.clientId)put('logs','old:'+x.clientId+':'+i,x)});
  if(!confirm(`Se van a cargar ${W.length} registros de la copia (${(o.clients||[]).length} clientes, ${Object.keys(o.plans||{}).length} planes). Lo que tenga el mismo nombre se reemplaza. ¿Seguir?`))return;
  let ok=0,bad=0;flash('Restaurando… no cierres la página.');
  window.TA_quiet=true;for(const [col,id,data] of W){try{await db.doc(col+'/'+id).set(data);ok++}catch(e){bad++}}window.TA_quiet=false;
  flash(bad?`Listo: ${ok} registros cargados, ${bad} con error.`:`Listo: ${ok} registros cargados.`,!!bad)});
$('#vidFile').addEventListener('change',async ev=>{""")

R('<button class="sm ghost" data-a="dlVids">⬇️ Videos (zip)</button>', '')
import os
out=os.environ.get('OUT','/home/user/trainerapp/public/index.html')
open(out, 'w').write(s)
print('ok', n, n2)
