# Baut aus der Webfassung (../index.html, ../app.js) die Offline-Fassung für die App.
import re,shutil,os
W='build/assets/www'; shutil.rmtree('build',ignore_errors=True); os.makedirs(W)
shutil.copytree('lib',W+'/lib'); shutil.copytree('fonts',W+'/fonts')
def rep(s,a,b):
    assert s.count(a)==1,(s.count(a),a); return s.replace(a,b)
h=open('../index.html').read(); j=open('../app.js').read()
h,n=re.subn(r'<link rel="stylesheet" href="https://fonts[^>]+>','<link rel="stylesheet" href="fonts/fonts.css">',h); assert n==1
h=rep(h,'<claude-share></claude-share>',''); h=re.sub(r'<meta name="claude:search"[^>]+>\n','',h)
h=rep(h,'background:light-dark(#ffe3e7,#4a1f2a)','background:var(--msg)')
# light-dark() braucht ein sehr neues WebView: durch klassische Variablen ersetzen
m=re.search(r'^:root\{color-scheme:light dark;(.*)\}$',h,re.M); v=m[1]+';--msg:light-dark(#ffe3e7,#4a1f2a);--tink:light-dark(#17181d,#f1f1ea)'
p=r'light-dark\(([^,()]+),([^()]+)\)'
h=h.replace(m[0],':root{color-scheme:light dark;'+re.sub(p,r'\1',v)+'}\n@media(prefers-color-scheme:dark){:root{'+re.sub(p,r'\2',v)+'}}'); assert 'light-dark' not in h
j=rep(j,"'light-dark(#17181d,#f1f1ea)'","'var(--tink)'")
j=rep(j,"'https://cdnjs.cloudflare.com/ajax/libs/'","'lib/'")
j=rep(j,"banner('Ohne Cloud-Zugriff: Deine Hefte liegen nur in diesem Browser.');","dl = window.NBdl;")
j=rep(j,"cloud ? 'Gespeichert' : 'Nur auf diesem Gerät'","'Gespeichert'")
j=rep(j,"In der Claude-App geht es nicht: Öffne die Seite dafür im Browser.","Erlaube es in den Android-Einstellungen unter Apps, Notizbücher, Berechtigungen.")
j=rep(j,"mr.start(4000);","mr.start(4000); NBAndroid.awake(true);"); j=rep(j,"clearInterval(R.iv);","clearInterval(R.iv); NBAndroid.awake(false);")
j=rep(j,"\nboot();\n","\nwindow.NBback = () => { if (dlg.open) { dlg.close(); return true; } if (editing) { commitText(); return true; } if (!$('panel').hidden) { $('panel').hidden = true; return true; } if (note) { go(''); return true; } return false; };\nboot();\n")
open(W+'/app.js','w').write(j)
open(W+'/native.js','w').write('''// Speichern über den Android-Dateidialog
{ let done; window.NBsaved = r => { const d = done; done = null; if (d) r === 'ok' ? d[0]({ status: 'saved' }) : d[1](r === 'declined' ? { code: r } : { message: 'Die Datei konnte nicht gespeichert werden.' }); };
window.NBdl = { async save({ filename, data }) { const S = 768 * 1024;
  for (let i = 0; i < data.size; i += S) { const b = await new Promise((r, j) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.onerror = j; f.readAsDataURL(data.slice(i, i + S)); }); if (!NBAndroid.chunk(b, i === 0)) throw { message: 'Zu wenig Speicherplatz.' }; }
  return new Promise((r, j) => { done = [r, j]; NBAndroid.save(filename, 'application/pdf'); }); } }; }
''')
h=rep(h,'<script src="app.js">','<script src="native.js"></script><script src="app.js">')
open(W+'/index.html','w').write(h)
assert 'https://' not in h and 'https://' not in j
