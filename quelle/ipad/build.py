# Baut die installierbare Web-App (PWA) für iPad/iPhone nach ./app aus ../index.html und ../app.js
import re,shutil,os,json,hashlib,subprocess
W='app'; shutil.rmtree(W,ignore_errors=True); os.makedirs(W)
shutil.copytree('../android/lib',W+'/lib'); shutil.copytree('../android/fonts',W+'/fonts')
def rep(s,a,b):
    assert s.count(a)==1,(s.count(a),a); return s.replace(a,b)
h=open('../index.html').read(); j=open('../app.js').read()
h,n=re.subn(r'<link rel="stylesheet" href="https://fonts[^>]+>','<link rel="stylesheet" href="fonts/fonts.css">\n<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="icon-180.png"><link rel="icon" href="icon-192.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Notizbücher"><meta name="theme-color" content="#2340c7">',h); assert n==1
h=rep(h,'<claude-share></claude-share>',''); h=re.sub(r'<meta name="claude:search"[^>]+>\n','',h)
h=rep(h,'background:light-dark(#ffe3e7,#4a1f2a)','background:var(--msg)')
m=re.search(r'^:root\{color-scheme:light dark;(.*)\}$',h,re.M); v=m[1]+';--msg:light-dark(#ffe3e7,#4a1f2a);--tink:light-dark(#17181d,#f1f1ea)'
p=r'light-dark\(([^,()]+),([^()]+)\)'
h=h.replace(m[0],':root{color-scheme:light dark;'+re.sub(p,r'\1',v)+'}\n@media(prefers-color-scheme:dark){:root{'+re.sub(p,r'\2',v)+'}}'); assert 'light-dark' not in h
j=rep(j,"'light-dark(#17181d,#f1f1ea)'","'var(--tink)'")
j=rep(j,"'https://cdnjs.cloudflare.com/ajax/libs/'","'lib/'")
j=rep(j,"banner('Ohne Cloud-Zugriff: Deine Hefte liegen nur in diesem Browser.');","dl = pwa; if (!installed) banner('Zum Installieren: in Safari auf Teilen tippen, dann „Zum Home-Bildschirm“. Lege deine Hefte erst danach in der installierten App an.');")
j=rep(j,"cloud ? 'Gespeichert' : 'Nur auf diesem Gerät'","'Gespeichert'")
j=rep(j,"In der Claude-App geht es nicht: Öffne die Seite dafür im Browser.","Erlaube es in den iPad-Einstellungen für diese App oder für Safari.")
j=rep(j,"\nboot();\n","""
/* iPad: installierte Web-App */
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pwa = { save({ filename, data }) { // iOS öffnet das Teilen-Menü nur direkt aus einem Fingertipp, daher der eigene Knopf
  const f = new File([data], filename, { type: 'application/pdf' }), share = navigator.canShare?.({ files: [f] });
  return new Promise((r, j) => { let busy = false; const end = () => { if (!busy) j({ code: 'declined' }); }; $('toast').hidden = true;
    modal(`<h3>PDF ist fertig</h3><p>${esc(filename)}</p><div class="end"><button data-x>Abbrechen</button><button class="pri" id="pS">${share ? 'Sichern oder teilen' : 'Herunterladen'}</button></div>`);
    dlg.addEventListener('close', end, { once: true });
    $('pS').onclick = async () => { busy = true;
      try { if (share) await navigator.share({ files: [f] }); else { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); } r({ status: 'saved' }); } catch (e) { j(e?.name === 'AbortError' ? { code: 'declined' } : { message: 'Die Datei konnte nicht gesichert werden.' }); }
      if (dlg.open) dlg.close(); };
  }); } };
navigator.serviceWorker?.register('sw.js').catch(() => {}); navigator.storage?.persist?.().catch(() => {});
boot();
""")
open(W+'/app.js','w').write(j); open(W+'/index.html','w').write(h); assert 'https://' not in h+j
json.dump({"name":"Notizbücher","short_name":"Notizbücher","lang":"de","start_url":"./","scope":"./","id":"./","display":"standalone","background_color":"#2340c7","theme_color":"#2340c7","icons":[{"src":f"icon-{s}.png","sizes":f"{s}x{s}","type":"image/png"} for s in (192,512)]},open(W+'/manifest.webmanifest','w'),ensure_ascii=False)
subprocess.check_call(['node','icon.js'])
fs=sorted(os.path.relpath(os.path.join(d,f),W) for d,_,x in os.walk(W) for f in x)
ver=hashlib.sha256(b''.join(open(W+'/'+f,'rb').read() for f in fs)).hexdigest()[:10]
open(W+'/sw.js','w').write(f"""// Hält alle App-Dateien offline vor; bei neuer Version wird alles frisch geladen.
const V = 'nb-{ver}', F = {json.dumps(['./']+[f for f in fs if f!='index.html'])};
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(F.map(u => new Request(u, {{ cache: 'reload' }})))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('nb-') && x !== V).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => {{ if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin) e.respondWith(caches.open(V).then(c => e.request.mode === 'navigate' ? c.match('./') : c.match(e.request)).then(r => r || fetch(e.request))); }});
""")
