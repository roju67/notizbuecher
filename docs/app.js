'use strict';
/* Aufbau: Hilfen · Speicher (Outbox, Cloud/Lokal) · Regal · Striche · Editor · Werkzeuge · Ton · PDF */
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const IC = {
 back:'M15 5l-7 7 7 7', undo:'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3', redo:'M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3',
 hand:'M7 12V6a1.500 1.500 0 0 1 3 0v5V4.500a1.500 1.500 0 0 1 3 0V11V5.500a1.500 1.500 0 0 1 3 0V12V8a1.500 1.500 0 0 1 3 0v6a7 7 0 0 1-12.500 4.500L3.500 14a1.600 1.600 0 0 1 2.500-2z',
 pen:'M4 20l1.200-5L16 4.200a2 2 0 0 1 2.800 0l1 1a2 2 0 0 1 0 2.800L9 18.800zM14 6l4 4', hl:'M9 14l-3 3v3h5l2-2M9 14l8-10 4 4-9 9zM3 22h18',
 er:'M8 20l-5-5L13 5l7 7-8 8zM8 10l7 7M8 20h13', lasso:'M12 4c5 0 9 2.500 9 6s-4 6-9 6-9-2.500-9-6 4-6 9-6M7 15c-2 2 0 4 1 4s1 2-1 3',
 text:'M5 6V4h14v2M12 4v16M9 20h6', img:'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01', mic:'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3M5 11a7 7 0 0 0 14 0M12 18v3',
 pages:'M8 3h11v14H8zM5 7v14h11', dots:'M5 12h.01M12 12h.01M19 12h.01', up:'M6 15l6-6 6 6', down:'M6 9l6 6 6-6', bin:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
 play:'M7 4l13 8-13 8z', pause:'M8 5v14M16 5v14', stop:'M6 6h12v12H6z', x:'M6 6l12 12M18 6L6 18' };
const ic = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[n]}"${n === 'dots' ? ' stroke-width="3.500"' : ''}/></svg>`;
let toastT;
function toast(text, act, fn) {
  const t = $('toast'); t.textContent = text; t.hidden = false;
  if (act) { const b = document.createElement('button'); b.textContent = act; b.onclick = () => { t.hidden = true; fn(); }; t.append(b); }
  else { const s = document.createElement('span'); t.append(s); }
  clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, act ? 7000 : 4500);
}
const banner = t => { $('msg').hidden = !t; $('msg').textContent = t || ''; };

/* ---------- Speicher ---------- */
const mem = new Map();
const idb = new Promise(r => { try { const q = indexedDB.open('notizbuecher', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); } catch { r(null); } });
const kv = {
  async op(mode, f) { const d = await idb; if (!d) return; return new Promise((r, j) => { const t = d.transaction('kv', mode), q = f(t.objectStore('kv')); t.oncomplete = () => r(q.result); t.onerror = t.onabort = () => j(t.error); }); },
  async set(k, v) { mem.set(k, v); await kv.op('readwrite', s => s.put(v, k)); },
  async del(k) { mem.delete(k); await kv.op('readwrite', s => s.delete(k)); },
  async get(k) { return mem.get(k) ?? await kv.op('readonly', s => s.get(k)); },
  async all(prefix) { const r = IDBKeyRange.bound(prefix, prefix + '\uffff'), [k, v] = [await kv.op('readonly', s => s.getAllKeys(r)), await kv.op('readonly', s => s.getAll(r))]; return (k || []).map((x, i) => [x, v[i]]); }
};
let db = null, assets = null, dl = null, base = 'local/me/x', cloud = false, ready = false;
const out = new Map();          // Pfad -> {data|null, t}: noch nicht bestätigte Schreibvorgänge
const busy = new Set(); const subs = new Set(); const wait = new Map();
let full = false;
const parent = p => p.slice(0, p.lastIndexOf('/'));
const local = {
  async set(p, d) { await kv.set('doc:' + p, d); }, async del(p) { await kv.del('doc:' + p); }
};
function sub(coll, cb) {
  // cb(Map id->data, bestätigt). Eigene, noch offene Schreibvorgänge liegen immer darüber.
  let docs = new Map(), ok = false, un = () => {}, timer;
  const emit = () => { const m = new Map(docs); for (const [p, o] of out) if (parent(p) === coll) { const id = p.slice(coll.length + 1); o.data ? m.set(id, o.data) : m.delete(id); } cb(m, ok); };
  const s = { coll, emit, put(id, d) { d ? docs.set(id, d) : docs.delete(id); } }; subs.add(s);
  if (cloud) {
    timer = setTimeout(() => banner('Die Cloud antwortet gerade nicht. Ich versuche es weiter.'), 10000);
    un = db.collection(coll).onSnapshot(q => { docs = new Map(q.docs.map(d => [d.id, d.data()])); if (!q.metadata.fromCache) { ok = true; clearTimeout(timer); if (!full) banner(''); } emit(); },
      () => { clearTimeout(timer); banner('Die Verbindung zur Cloud ist abgerissen. Bitte lade die Seite neu; Ungespeichertes bleibt auf diesem Gerät.'); });
  } else kv.all('doc:' + coll + '/').then(a => { for (const [k, v] of a) { const id = k.slice(4 + coll.length); if (!id.slice(1).includes('/')) docs.set(id.slice(1), v); } ok = true; emit(); }).catch(() => { ok = true; emit(); });
  return () => { subs.delete(s); clearTimeout(timer); un(); };
}
function write(path, data, delay = 0) {
  const o = { data, t: Date.now() }; out.set(path, o);
  if (cloud) kv.set('out:' + path, o).catch(() => {});
  status(); clearTimeout(wait.get(path)); wait.set(path, setTimeout(() => flush(path), delay));
}
async function flush(path, tries = 0) {
  clearTimeout(wait.get(path));
  if (busy.has(path)) return; const o = out.get(path); if (!o) return;
  busy.add(path);
  try {
    if (cloud) await (o.data ? db.doc(path).set(o.data) : db.doc(path).delete()); else await (o.data ? local.set(path, o.data) : local.del(path));
    for (const s of subs) if (s.coll === parent(path)) s.put(path.slice(s.coll.length + 1), o.data);
    tries = 0; full = false;
    if (out.get(path) === o) { out.delete(path); if (cloud) kv.del('out:' + path).catch(() => {}); }
  } catch (e) {
    tries++;
    if (e?.code === 'quota_exceeded') { full = true; banner('Der Cloud-Speicher ist voll. Lösche Notizbücher endgültig aus dem Papierkorb, damit wieder gespeichert wird.'); }
  }
  busy.delete(path);
  if (out.has(path)) wait.set(path, setTimeout(() => flush(path, tries), tries ? Math.min(60000, 2000 * 2 ** tries) : 300));
  status(tries > 0);
}
const flushAll = () => { for (const p of out.keys()) flush(p); };
function status(bad) { const s = $('stat'); if (!s) return; s.className = bad ? 'bad' : ''; s.textContent = bad ? 'Noch nicht gespeichert' : out.size ? 'Speichert …' : 'Gespeichert'; }
async function replayOutbox() {
  // Reste einer früheren Sitzung: neuere Cloud-Stände gewinnen, Striche werden zusammengeführt.
  for (const [k, o] of await kv.all('out:' + base).catch(() => [])) {
    const p = k.slice(4);
    try {
      const s = await db.doc(p).get(), c = s.exists ? s.data() : null;
      if (c && o.data && (c.u || 0) > o.t) {
        if (!o.data.items) { await kv.del(k); continue; }
        const have = new Set(c.items.map(i => i.id)); o.data = { ...c, items: [...c.items, ...o.data.items.filter(i => !have.has(i.id))] };
      }
    } catch {}
    if (!out.has(p)) { out.set(p, o); flush(p); }
  }
  for (const s of subs) s.emit();
}
const urls = new Map();
async function putBlob(blob, type = blob.type) {
  if (assets) return (await assets.upload(blob, { type })).id;
  if (cloud) throw { message: 'Dateien kann hier nur hochladen, wer das Artefakt bearbeiten darf.' };
  const id = 'l:' + uid(); await kv.set('blob:' + id, blob); return id;
}
async function getBlob(ref) {
  if (ref.startsWith('l:')) { const b = await kv.get('blob:' + ref); if (!b) throw Error('fehlt'); return b; }
  const r = await fetch('/_blob/' + ref); if (!r.ok) throw Error('fehlt'); return r.blob();
}
async function urlOf(ref) { if (!ref.startsWith('l:')) return '/_blob/' + ref; if (!urls.has(ref)) urls.set(ref, URL.createObjectURL(await getBlob(ref))); return urls.get(ref); }
const delBlob = ref => (ref.startsWith('l:') ? kv.del('blob:' + ref) : assets?.delete(ref))?.catch?.(() => {});
const why = e => e?.code === 'too_large' ? 'Die Datei ist zu groß (höchstens 32 MB).' : e?.code === 'quota_or_state' ? 'Der Dateispeicher ist voll.' : e?.message || 'Unbekannter Fehler.';

/* ---------- Regal ---------- */
const COV = ['#2340c7', '#d32442', '#f2b21b', '#138a5b', '#f0762b', '#7a43c9', '#20232f', '#e87aa4'];
const PAP = { line: 'Liniert', grid: 'Kariert', dot: 'Punkte', corn: 'Cornell', blank: 'Blanko' }, TON = { w: 'Weiß', c: 'Creme', d: 'Dunkel' };
let notes = new Map(), subj = new Map(), view = 'all', loaded = false;
const nPath = id => base + '/' + id, sPath = id => base + '/lists/subjects/' + id;
const saveNote = (n, delay = 0) => { n.u = Date.now(); notes.set(n.id, n); write(nPath(n.id), JSON.parse(JSON.stringify(n)), delay); };
const fmt = t => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
function shelf() {
  const all = [...notes.values()], live = all.filter(n => !n.trash);
  if (view !== 'all' && view !== 'trash' && !subj.has(view)) view = 'all';
  const row = (id, name, c, dot) => `<button data-v="${esc(id)}" class="${view === id ? 'on' : ''}">${dot ? `<i style="background:${esc(dot)}"></i>` : ''}${esc(name)}<span>${c}</span></button>`;
  const ss = [...subj].sort((a, b) => a[1].name.localeCompare(b[1].name, 'de'));
  $('side').innerHTML = '<h1>Notizbücher</h1>' + row('all', 'Alle', live.length) + ss.map(([id, s]) => row(id, s.name, live.filter(n => n.subject === id).length, s.color)).join('') +
    '<button id="addS">+ Fach anlegen</button><div class="sp"></div>' + row('trash', 'Papierkorb', all.length - live.length);
  const q = $('q').value.trim().toLowerCase(), so = $('sort').value;
  const list = (view === 'trash' ? all.filter(n => n.trash) : live.filter(n => view === 'all' || n.subject === view))
    .filter(n => !q || (n.title + ' ' + (n.text || '') + ' ' + (n.pdfText || '')).toLowerCase().includes(q)).sort((a, b) => so === 't' ? a.title.localeCompare(b.title, 'de', { numeric: true }) : b[so] - a[so]);
  $('head').textContent = view === 'all' ? 'Alle Hefte' : view === 'trash' ? 'Papierkorb' : subj.get(view).name;
  if (subj.has(view)) { const b = document.createElement('button'); b.innerHTML = ic('dots'); b.ariaLabel = 'Fach bearbeiten'; b.onclick = () => subjectDlg(view); $('head').append(' ', b); }
  $('shelf').innerHTML = list.map(n => `<article class="nb"><button class="cover" style="--c:${esc(n.color)}" data-o="${esc(n.id)}" aria-label="${esc(n.title)} öffnen"><b>${esc(n.title)}</b></button><p><strong>${esc(n.title)}</strong>${n.pages.length} ${n.pages.length === 1 ? 'Seite' : 'Seiten'}${n.recs?.length ? ', mit Ton' : ''}<br>${fmt(n.u)}</p><button class="more" data-m="${esc(n.id)}" aria-label="Optionen für ${esc(n.title)}">${ic('dots')}</button></article>`).join('');
  $('empty').hidden = !loaded || all.length > 0;
  $('none').hidden = !!list.length || !$('empty').hidden;
  $('none').textContent = !loaded ? 'Notizbücher werden geladen …' : q ? 'Nichts gefunden.' : view === 'trash' ? 'Der Papierkorb ist leer.' : 'Hier liegt noch kein Heft.';
  for (const b of ['new', 'new2', 'impNew', 'imp2']) $(b).disabled = !loaded;
}
const dlg = $('dlg');
function modal(html, onSubmit) {
  dlg.innerHTML = html; if (!dlg.open) dlg.showModal();
  const f = dlg.querySelector('form'); if (f) f.onsubmit = e => { e.preventDefault(); const d = Object.fromEntries(new FormData(f)); dlg.close(); onSubmit?.(d); };
  for (const c of dlg.querySelectorAll('[data-x]')) c.onclick = () => dlg.close();
}
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
const radios = (name, o, sel, col) => `<div class="pick">${(col ? o.map(c => [c, c]) : Object.entries(o)).map(([v, t]) => `<label><input type="radio" name="${name}" value="${v}" ${v === sel ? 'checked' : ''} aria-label="${t}">${col ? `<i style="--c:${v}"></i>` : `<span>${t}</span>`}</label>`).join('')}</div>`;
const ends = t => `<div class="end"><button type="button" data-x>Abbrechen</button><button class="pri">${t}</button></div>`;
function noteDlg(n) {
  const neu = !n;
  modal(`<h3>${neu ? 'Neues Notizbuch' : 'Notizbuch bearbeiten'}</h3><form><label class="f">Name<input type="text" id="nT" name="title" maxlength="80" placeholder="z. B. Biologie 11" value="${esc(n?.title)}"></label>
  <label class="f">Fach<select id="nS" name="subject"><option value="">Ohne Fach</option>${[...subj].map(([id, s]) => `<option value="${esc(id)}" ${id === (n ? n.subject : view) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
  <fieldset><legend>Einband</legend>${radios('color', COV, n?.color || COV[notes.size % COV.length], 1)}</fieldset>
  ${neu ? `<fieldset><legend>Papier</legend>${radios('paper', PAP, 'line')}</fieldset><fieldset><legend>Papierfarbe</legend>${radios('tone', TON, 'w')}</fieldset>` : ''}${ends(neu ? 'Anlegen' : 'Übernehmen')}</form>`, d => {
    const title = d.title.trim() || n?.title || 'Ohne Titel';
    if (!neu) return saveNote({ ...notes.get(n.id), title, subject: d.subject, color: d.color }), shelf();
    const t = { id: 'n' + uid(), title, subject: d.subject, color: d.color, cr: Date.now(), pages: [{ id: 'p' + uid(), paper: d.paper, tone: d.tone, w: 794, h: 1123 }], recs: [] };
    saveNote(t); fresh = t.id; go(t.id);
  });
}
function subjectDlg(id) {
  const s = subj.get(id);
  modal(`<h3>${s ? 'Fach bearbeiten' : 'Fach anlegen'}</h3><form><label class="f">Name<input type="text" id="sN" name="name" required maxlength="40" value="${esc(s?.name)}"></label><fieldset><legend>Farbe</legend>${radios('color', COV, s?.color || COV[subj.size % COV.length], 1)}</fieldset>${s ? '<button type="button" class="dan" id="sD">Fach löschen (Hefte bleiben)</button>' : ''}${ends('Speichern')}</form>`, d => { const k = id || 's' + uid(); subj.set(k, { name: d.name, color: d.color }); write(sPath(k), subj.get(k)); view = k; shelf(); });
  if (s) $('sD').onclick = () => { dlg.close(); subj.delete(id); write(sPath(id), null); for (const n of notes.values()) if (n.subject === id) saveNote({ ...n, subject: '' }); view = 'all'; shelf(); };
}
function noteMenu(n) {
  modal(`<h3>${esc(n.title)}</h3><div class="menu">${n.trash ? '<button id="mR">Wiederherstellen</button><button class="dan" id="mD">Endgültig löschen</button>' : '<button id="mE">Umbenennen, Fach und Einband</button><button class="dan" id="mT">In den Papierkorb</button>'}<button data-x>Schließen</button></div>`);
  if (n.trash) {
    $('mR').onclick = () => { dlg.close(); saveNote({ ...n, trash: false }); shelf(); };
    $('mD').onclick = () => { modal(`<h3>Endgültig löschen?</h3><p>„${esc(n.title)}“ mit allen Seiten, Bildern und Aufnahmen lässt sich danach nicht zurückholen.</p><form>${ends('Löschen')}</form>`, () => purge(n)); };
  } else { $('mE').onclick = () => noteDlg(n); $('mT').onclick = () => { dlg.close(); saveNote({ ...n, trash: true }); shelf(); toast('In den Papierkorb gelegt.', 'Rückgängig', () => { saveNote({ ...n, trash: false }); shelf(); }); }; }
}
function purge(n) {
  const coll = nPath(n.id) + '/pages', refs = new Set((n.recs || []).map(r => r.a)); if (n.pdfs) n.pdfs.forEach(r => refs.add(r));
  let done; const un = sub(coll, (m, ok) => { if (!ok || done) return; done = 1; for (const [id, d] of m) { for (const i of d.items) if (i.k === 'i') refs.add(i.a); write(coll + '/' + id, null); }
    refs.forEach(delBlob); notes.delete(n.id); write(nPath(n.id), null); shelf(); setTimeout(() => un()); });
}
$('side').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'addS') return subjectDlg(); view = b.dataset.v; shelf(); };
$('shelf').onclick = e => { const o = e.target.closest('[data-o]'), m = e.target.closest('[data-m]'); if (m) noteMenu(notes.get(m.dataset.m)); else if (o) { const n = notes.get(o.dataset.o); n.trash ? noteMenu(n) : go(n.id); } };
$('q').oninput = $('sort').onchange = shelf; $('new').onclick = $('new2').onclick = () => noteDlg();
$('impNew').onclick = $('imp2').onclick = () => $('fPdf').click();

/* ---------- Striche ---------- */
const A64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', D64 = Object.fromEntries([...A64].map((c, i) => [c, i]));
function enc(pts) { let s = '', l = [0, 0, 0]; const M = [10, 10, 31]; for (let i = 0; i < pts.length; i++) { const k = i % 3, q = Math.round(pts[i] * M[k]); let d = q - l[k]; l[k] = q; let v = d < 0 ? -2 * d - 1 : 2 * d; do { const b = v & 31; v >>= 5; s += A64[v ? b | 32 : b]; } while (v); } return s; }
function dec(s) { const r = [], l = [0, 0, 0], M = [10, 10, 31]; let v = 0, sh = 0; for (const c of s) { const b = D64[c]; v |= (b & 31) << sh; sh += 5; if (b < 32) { const k = r.length % 3; l[k] += v & 1 ? -(v + 1) / 2 : v / 2; r.push(l[k] / M[k]); v = sh = 0; } } return r; }
const pack = i => i.k === 's' ? { ...i, pts: enc(i.pts) } : i, unpack = i => i.k === 's' ? { ...i, pts: dec(i.pts) } : { ...i };
function simplify(p, tol = .3) {
  const n = p.length / 3; if (n < 3) return p; const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [[0, n - 1]];
  while (st.length) { const [a, b] = st.pop(); let m = 0, mi = 0; const ax = p[a * 3], ay = p[a * 3 + 1], dx = p[b * 3] - ax, dy = p[b * 3 + 1] - ay, L = dx * dx + dy * dy || 1e-9;
    for (let i = a + 1; i < b; i++) { const px = p[i * 3] - ax, py = p[i * 3 + 1] - ay, t = clamp((px * dx + py * dy) / L, 0, 1), d = Math.hypot(px - t * dx, py - t * dy) + Math.abs(p[i * 3 + 2] - p[a * 3 + 2] - t * (p[b * 3 + 2] - p[a * 3 + 2])) * 1.2; if (d > m) { m = d; mi = i; } }
    if (m > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); } }
  const r = []; for (let i = 0; i < n; i++) if (keep[i]) r.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); return r;
}
const paths = new WeakMap(), boxes = new WeakMap();
const rad = (i, p) => i.w * (.35 + 1.1 * p) / 2;
function pathOf(it) {
  let P = paths.get(it); if (P) return P; P = new Path2D(); const p = it.pts, n = p.length / 3;
  if (it.b !== 'f') {
    P.moveTo(p[0], p[1]);
    if (n === 1) P.lineTo(p[0] + .01, p[1]);
    else if (it.s) for (let i = 1; i < n; i++) P.lineTo(p[i * 3], p[i * 3 + 1]);
    else { for (let i = 1; i < n - 1; i++) P.quadraticCurveTo(p[i * 3], p[i * 3 + 1], (p[i * 3] + p[i * 3 + 3]) / 2, (p[i * 3 + 1] + p[i * 3 + 4]) / 2); P.lineTo(p[n * 3 - 3], p[n * 3 - 2]); }
  } else {
    let f = [p.slice(0, 3)];
    if (it.s) for (let i = 1; i < n; i++) f.push(p.slice(i * 3, i * 3 + 3));
    else { for (let i = 1; i < n - 1; i++) { const a = f[f.length - 1], c = p.slice(i * 3, i * 3 + 3), b = [0, 1, 2].map(k => (c[k] + p[i * 3 + 3 + k]) / 2), m = clamp(Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3), 1, 10); for (let j = 1; j <= m; j++) { const t = j / m, u = 1 - t; f.push([0, 1, 2].map(k => u * u * a[k] + 2 * u * t * c[k] + t * t * b[k])); } } if (n > 1) f.push(p.slice(-3)); }
    // Kreise und Verbindungsflächen mit gleicher Drehrichtung: ergibt mit "nonzero" eine geschlossene Form
    f.forEach((c, i) => { const r = rad(it, c[2]); P.moveTo(c[0] + r, c[1]); P.arc(c[0], c[1], r, 0, 7); if (i) { const a = f[i - 1], q = rad(it, a[2]), L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L > .05) { const nx = -(c[1] - a[1]) / L, ny = (c[0] - a[0]) / L; P.moveTo(a[0] - nx * q, a[1] - ny * q); P.lineTo(c[0] - nx * r, c[1] - ny * r); P.lineTo(c[0] + nx * r, c[1] + ny * r); P.lineTo(a[0] + nx * q, a[1] + ny * q); P.closePath(); } } });
  }
  paths.set(it, P); return P;
}
const mctx = document.createElement('canvas').getContext('2d');
const font = i => `${i.bold ? 700 : 400} ${i.f}px Figtree, sans-serif`;
function wrap(i) { mctx.font = font(i); const o = []; for (const para of i.v.split('\n')) { let l = ''; for (let w of para.split(/(?<=\s)/)) { if (l && mctx.measureText(l + w.trimEnd()).width > i.w) { o.push(l); l = ''; } while (mctx.measureText(w.trimEnd()).width > i.w && w.length > 1) { let k = w.length - 1; while (k > 1 && mctx.measureText(w.slice(0, k)).width > i.w) k--; o.push(w.slice(0, k)); w = w.slice(k); } l += w; } o.push(l); } return o; }
function box(i) {
  let b = boxes.get(i); if (b) return b;
  if (i.k === 's') { let a = 1e9, c = 1e9, d = -1e9, e = -1e9; for (let j = 0; j < i.pts.length; j += 3) { a = Math.min(a, i.pts[j]); d = Math.max(d, i.pts[j]); c = Math.min(c, i.pts[j + 1]); e = Math.max(e, i.pts[j + 1]); } const m = i.w / 2; b = [a - m, c - m, d + m, e + m]; }
  else if (i.k === 't') b = [i.x, i.y, i.x + i.w, i.y + wrap(i).length * i.f * 1.35]; else b = [i.x, i.y, i.x + i.w, i.y + i.h];
  boxes.set(i, b); return b;
}
const union = a => a.reduce((r, i) => { const b = box(i); return [Math.min(r[0], b[0]), Math.min(r[1], b[1]), Math.max(r[2], b[2]), Math.max(r[3], b[3])]; }, [1e9, 1e9, -1e9, -1e9]);
function hit(i, x, y, r) {
  const b = box(i); if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) return false; if (i.k !== 's') return true;
  const p = i.pts, R = (r + i.w / 2) ** 2; for (let j = 0; j < p.length; j += 3) { const k = Math.max(0, j - 3), dx = p[j] - p[k], dy = p[j + 1] - p[k + 1], t = clamp(((x - p[k]) * dx + (y - p[k + 1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); if ((x - p[k] - t * dx) ** 2 + (y - p[k + 1] - t * dy) ** 2 <= R) return true; } return false;
}
function move(i, dx, dy, s = 1, ox = 0, oy = 0) {
  const X = x => ox + (x - ox) * s + dx, Y = y => oy + (y - oy) * s + dy;
  if (i.k === 's') return { ...i, w: i.w * s, pts: i.pts.map((v, j) => j % 3 === 0 ? X(v) : j % 3 === 1 ? Y(v) : v) };
  return { ...i, x: X(i.x), y: Y(i.y), w: i.w * s, ...(i.k === 't' ? { f: i.f * s } : { h: i.h * s }) };
}
function cut(i, x, y, r) { // Präziser Radierer: Strich an der Stelle auftrennen
  const p = i.pts, d = []; for (let j = 0; j < p.length; j += 3) { if (j) { const L = Math.hypot(p[j] - p[j - 3], p[j + 1] - p[j - 2]), m = Math.ceil(L / 1.5); for (let k = 1; k < m; k++) { const t = k / m; d.push([0, 1, 2].map(q => p[j - 3 + q] + t * (p[j + q] - p[j - 3 + q]))); } } d.push(p.slice(j, j + 3)); }
  const segs = []; let c = []; for (const q of d) if (Math.hypot(q[0] - x, q[1] - y) < r + i.w / 4) { if (c.length > 1) segs.push(c); c = []; } else c.push(q); if (c.length > 1) segs.push(c);
  return segs.map(s => ({ ...i, id: uid(), s: 1, pts: simplify(s.flat(), .15) }));
}
function shape(p) { // Halten am Strichende: Linie, Ellipse, Rechteck oder Dreieck
  const n = p.length / 3; if (n < 4) return null; let len = 0, a = 1e9, b = 1e9, c = -1e9, d = -1e9, area = 0;
  for (let i = 0; i < n; i++) { const x = p[i * 3], y = p[i * 3 + 1], j = (i + 1) % n; a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); area += x * p[j * 3 + 1] - p[j * 3] * y; if (i) len += Math.hypot(x - p[i * 3 - 3], y - p[i * 3 - 2]); }
  const w = c - a, h = d - b, gap = Math.hypot(p[0] - p[n * 3 - 3], p[1] - p[n * 3 - 2]); area = Math.abs(area) / 2; if (len < 24) return null;
  if (gap > len * .9) { let q = p[n * 3 - 3], e = p[n * 3 - 2]; if (Math.abs(q - p[0]) < gap * .06) q = p[0]; if (Math.abs(e - p[1]) < gap * .06) e = p[1]; return [p[0], p[1], .5, q, e, .5]; }
  if (gap > len * .2 || w < 12 || h < 12) return null; const f = area / (w * h);
  if (f > .87) return [a, b, .5, c, b, .5, c, d, .5, a, d, .5, a, b, .5];
  if (f > .66) { const r = []; let rx = w / 2, ry = h / 2; if (Math.abs(w - h) < (w + h) * .08) rx = ry = (w + h) / 4; for (let i = 0; i <= 60; i++) r.push((a + c) / 2 + rx * Math.cos(i * Math.PI / 30), (b + d) / 2 + ry * Math.sin(i * Math.PI / 30), .5); return r; }
  if (f > .36) { const s = simplify(p, Math.max(w, h) * .13), q = []; for (let i = 0; i < s.length - 3; i += 3) q.push(s[i], s[i + 1], .5); if (q.length === 9) return [...q, q[0], q[1], .5]; }
  return null;
}

/* ---------- Seiten zeichnen ---------- */
const imgs = new Map(), pdfs = new Map(), libs = new Map();
const lib = src => { if (!libs.has(src)) libs.set(src, new Promise((r, j) => { const s = document.createElement('script'); s.src = src; s.onload = r; s.onerror = () => { libs.delete(src); j({ message: 'Eine Zusatzbibliothek konnte nicht geladen werden.' }); }; document.head.append(s); })); return libs.get(src); };
const CDN = 'lib/';
async function openPdf(buf) { await lib(CDN + 'pdf.js/3.11.174/pdf.min.js'); pdfjsLib.GlobalWorkerOptions.workerSrc = CDN + 'pdf.js/3.11.174/pdf.worker.min.js'; return pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise; }
const pdfOf = ref => { if (!pdfs.has(ref)) { const p = getBlob(ref).then(b => b.arrayBuffer()).then(openPdf); p.catch(() => pdfs.delete(ref)); pdfs.set(ref, p); } return pdfs.get(ref); };
function loadImg(ref) { if (!imgs.has(ref)) { const o = { el: null }; o.p = urlOf(ref).then(u => new Promise(r => { const m = new Image(); m.onload = () => { o.el = m; r(); }; m.onerror = () => { o.bad = 1; r(); }; m.src = u; })).catch(() => { o.bad = 1; }); imgs.set(ref, o); } return imgs.get(ref); }
async function bgOf(m, scale) { const d = await pdfOf(m.pdf), pg = await d.getPage(m.n), v0 = pg.getViewport({ scale: 1 }), v = pg.getViewport({ scale: m.w * scale / v0.width }), c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height); await pg.render({ canvasContext: c.getContext('2d'), viewport: v }).promise; return c; }
const inkCol = (c, m) => c === 'ink' ? (m.tone === 'd' && !m.pdf ? '#f1f1ea' : '#17181d') : c;
function paper(x, m) {
  x.fillStyle = m.pdf ? '#fff' : { w: '#fff', c: '#fdf6e3', d: '#1d2030' }[m.tone] || '#fff'; x.fillRect(0, 0, m.w, m.h); if (m.pdf) return;
  const dk = m.tone === 'd'; x.strokeStyle = dk ? '#3c4260' : '#c3cbea'; x.fillStyle = dk ? '#5b628a' : '#9ba6d2'; x.lineWidth = 1; x.beginPath();
  if (m.paper === 'line' || m.paper === 'corn') for (let y = 96; y < m.h - 30; y += 32) { if (m.paper === 'corn' && y > m.h - 200) break; x.moveTo(m.paper === 'corn' ? 220 : 0, y); x.lineTo(m.w, y); }
  if (m.paper === 'grid') { for (let a = 19; a < m.w; a += 18.9) { x.moveTo(a, 0); x.lineTo(a, m.h); } for (let a = 19; a < m.h; a += 18.9) { x.moveTo(0, a); x.lineTo(m.w, a); } }
  x.stroke();
  if (m.paper === 'dot') { x.beginPath(); for (let a = 24; a < m.w; a += 24) for (let b = 24; b < m.h; b += 24) x.rect(a - .9, b - .9, 1.8, 1.8); x.fill(); }
  x.strokeStyle = dk ? '#a34a5e' : '#f09aa9'; x.beginPath(); if (m.paper === 'line') { x.moveTo(84, 0); x.lineTo(84, m.h); } if (m.paper === 'corn') { x.moveTo(220, 0); x.lineTo(220, m.h - 190); x.moveTo(0, m.h - 190); x.lineTo(m.w, m.h - 190); } x.stroke();
}
function item(x, i, m) {
  x.save();
  if (late(i)) x.globalAlpha = .18;
  if (i.k === 's') { const P = pathOf(i); x.lineCap = x.lineJoin = 'round'; if (i.b === 'h') { if (m.tone === 'd' && !m.pdf) x.globalAlpha *= .4; else x.globalCompositeOperation = 'multiply'; } x.fillStyle = x.strokeStyle = inkCol(i.c, m); if (i.b === 'f') x.fill(P); else { x.lineWidth = i.w; x.stroke(P); } }
  else if (i.k === 't') { x.font = font(i); x.fillStyle = inkCol(i.c, m); x.textBaseline = 'middle'; wrap(i).forEach((l, k) => x.fillText(l, i.x, i.y + (k + .5) * i.f * 1.35)); }
  else { const o = loadImg(i.a); if (o.el) x.drawImage(o.el, i.x, i.y, i.w, i.h); else { x.fillStyle = '#8894c844'; x.fillRect(i.x, i.y, i.w, i.h); if (!o.bad) o.p.then(() => P4.forEach(p => p.items.includes(i) && inval(p))); } }
  x.restore();
}
const layer = i => i.k === 'i' ? 0 : i.b === 'h' ? 1 : 2;
function paint(x, P, skip, bg) { paper(x, P.m); bg = bg || P.bg?.c; if (bg) x.drawImage(bg, 0, 0, P.m.w, P.m.h); for (let l = 0; l < 3; l++) for (const i of P.items) if (layer(i) === l && !skip?.has(i.id)) item(x, i, P.m); }

/* ---------- Editor ---------- */
let note = null, fresh = null, z = 1, unPages = null, locked = false, pagesMap = new Map(), P4 = [], undo = [], redo = [], sel = null, clip = null, editing = null, g = null, lastZ = 0;
const stage = $('stage'), sheets = $('sheets');
const S = { tool: 'pen', pen: { c: 'ink', w: 3, b: 'f' }, hl: { c: '#ffe14a', w: 20 }, er: { w: 14, m: 'o' }, text: { c: 'ink', f: 20, bold: false }, finger: null };
try { const o = JSON.parse(localStorage.getItem('nb-tools')); if (o) for (const k in S) if (k in o) S[k] = o[k]; } catch {}
const keep = () => { try { localStorage.setItem('nb-tools', JSON.stringify(S)); } catch {} };
const zNext = () => lastZ = Math.max(lastZ + 1, Date.now());
const go = id => { location.hash = id ? id : 'regal'; };
function route() {
  const id = location.hash.slice(1), n = notes.get(id);
  if (note && note.id === id) return; if (note) closeNote(); if (n && !n.trash && loaded) openNote(n); else shelf();
}
addEventListener('hashchange', route);
function openNote(n) {
  note = { ...n, pages: [...n.pages], recs: [...n.recs || []] }; $('lib').hidden = true; $('ed').hidden = false; pagesMap = new Map(); undo = []; redo = []; sel = null; locked = fresh !== n.id; fresh = null;
  toolbar(); status(); layout(); fit(); stage.scrollTop = 0; recBar();
  let first = true; unPages = sub(nPath(n.id) + '/pages', (m, ok) => {
    if (ok && locked) { locked = false; } const by = {};
    for (const [id, d] of [...m].sort((a, b) => a[1].i - b[1].i)) { (by[d.page] ||= { items: new Map(), raw: [] }); for (const i of d.items) by[d.page].items.set(i.id, i); by[d.page].raw[d.i] = JSON.stringify(d.items); }
    for (const P of pagesMap.values()) { const b = by[P.m.id]; if (P.dirty || (g && g.P === P)) continue; const key = b ? b.raw.join('|') : ''; if (key === P.key) continue; if (sel?.P === P) sel = null;
      P.key = key; P.raw = b ? [...b.raw] : []; P.items = b ? [...b.items.values()].map(unpack).sort((a, c) => a.z - c.z) : []; for (const i of P.items) lastZ = Math.max(lastZ, i.z); inval(P); }
    if (first) { first = false; opts(); }
    if (ok) opts();
  });
}
function closeNote() {
  commitText(); if (recd) stopRec(); if (au) { au.pause(); au = null; } play = null; for (const P of pagesMap.values()) if (P.dirty) savePage(P); clearTimeout(noteT); if (noteDirty) persistNote(); flushAll();
  unPages?.(); note = null; sheets.replaceChildren(); P4 = []; pagesMap = new Map(); sel = null; if (clip?.some(i => i.k === 'i')) clip = null; imgs.clear(); pdfs.forEach(p => p.then(d => d.destroy(), () => {})); pdfs.clear(); $('panel').hidden = true; $('ed').hidden = true; $('lib').hidden = false; $('rec').hidden = true;
}
let noteT, noteDirty = false;
const touchNote = () => { noteDirty = true; clearTimeout(noteT); noteT = setTimeout(persistNote, 900); };
function persistNote() { if (!note) return; noteDirty = false; const t = [...pagesMap.values()].flatMap(P => P.items.filter(i => i.k === 't').map(i => i.v)).join(' ').slice(0, 20000); if (!locked) note.text = t; const cur = notes.get(note.id); if (cur) { note.subject = cur.subject; note.color = cur.color; } saveNote({ ...note }); }
function layout() {
  P4 = note.pages.map(m => { let P = pagesMap.get(m.id); if (!P) { P = { m, items: [], raw: [], key: '', el: document.createElement('div') }; P.el.className = 'page'; P.el.P = P; pagesMap.set(m.id, P); } if (P.m !== m) { P.m = m; P.at = 0; } return P; });
  const add = document.createElement('button'); add.className = 'pri'; add.textContent = 'Seite hinzufügen'; add.onclick = () => addPage(P4.length);
  sheets.replaceChildren(...P4.map(P => P.el), add); sizes(); if (!$('panel').hidden) panel();
}
function sizes() { for (const P of P4) { P.el.style.width = P.m.w * z + 'px'; P.el.style.height = P.m.h * z + 'px'; P.el.classList.toggle('hand', S.tool === 'hand'); } $('zv').textContent = Math.round(z * 100) + ' %'; vis(); }
let visQ = 0, drawT;
function vis() { if (visQ) return; visQ = requestAnimationFrame(() => { visQ = 0; const r = stage.getBoundingClientRect(); for (const P of P4) { const b = P.el.getBoundingClientRect(), on = b.bottom > r.top - 500 && b.top < r.bottom + 500;
  if (on && !P.base) { P.base = document.createElement('canvas'); P.live = document.createElement('canvas'); P.el.prepend(P.base, P.live); draw(P); }
  else if (!on && P.base && g?.P !== P && editing?.P !== P) { P.base.width = P.live.width = 0; P.base.remove(); P.live.remove(); P.base = P.live = P.bg = null; P.at = 0; }
  else if (on && P.at !== z) { clearTimeout(drawT); drawT = setTimeout(() => { for (const Q of P4) if (Q.base && Q.at !== z) draw(Q); }, 160); } } }); }
stage.addEventListener('scroll', () => { vis(); clearTimeout(stage.t); stage.t = setTimeout(() => { if (!$('panel').hidden) mark(); }, 200); }, { passive: true });
const dirtyDraw = new Set(); let dq = 0;
function inval(P) { dirtyDraw.add(P); if (!dq) dq = requestAnimationFrame(() => { dq = 0; for (const Q of dirtyDraw) if (Q.base) draw(Q); dirtyDraw.clear(); }); }
function draw(P) {
  const k = Math.min(z * (devicePixelRatio || 1), Math.sqrt(12e6 / (P.m.w * P.m.h))), W = Math.round(P.m.w * k), H = Math.round(P.m.h * k);
  for (const c of [P.base, P.live]) if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  P.k = k; P.at = z; const x = P.base.getContext('2d'); x.setTransform(k, 0, 0, k, 0, 0);
  const skip = new Set(sel?.P === P ? sel.items.map(i => i.id) : []); if (editing?.P === P && editing.old) skip.add(editing.old.id); paint(x, P, skip); live(P);
  if (P.m.pdf && !(P.bg?.k >= k * .95) && P.bgWait !== k) { P.bgWait = k; bgOf(P.m, k).then(c => { if (P.base) { P.bg = { c, k }; inval(P); } }, () => { if (!P.err) { P.err = 1; toast('Die PDF-Seite konnte nicht geladen werden.'); } }).finally(() => { if (P.bgWait === k) P.bgWait = 0; }); }
}
function live(P) {
  if (!P.live) return; const x = P.live.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, P.live.width, P.live.height); x.setTransform(P.k, 0, 0, P.k, 0, 0);
  P.live.style.mixBlendMode = g?.P === P && g.it?.b === 'h' && (P.m.tone !== 'd' || P.m.pdf) ? 'multiply' : '';
  if (g?.P === P) { if (g.it) { paths.delete(g.it); x.save(); item(x, g.it, P.m); x.restore(); }
    if (g.kind === 'lasso') { x.setLineDash([6 / z, 5 / z]); x.lineWidth = 1.8 / z; x.strokeStyle = '#4a6bff'; x.beginPath(); g.poly.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); x.stroke(); }
    if (g.kind === 'erase') { x.beginPath(); x.arc(g.x, g.y, S.er.w, 0, 7); x.fillStyle = '#8894c833'; x.fill(); x.strokeStyle = '#7480b5'; x.lineWidth = 1 / z; x.stroke(); } }
  if (sel?.P === P) { const t = sel.t || { dx: 0, dy: 0, s: 1 }, b = sel.box; x.save(); x.translate(b[0] + t.dx, b[1] + t.dy); x.scale(t.s, t.s); x.translate(-b[0], -b[1]); for (let l = 0; l < 3; l++) for (const i of sel.items) if (layer(i) === l) item(x, i, P.m); x.restore();
    const c = [b[0] + t.dx - 6, b[1] + t.dy - 6, (b[2] - b[0]) * t.s + 12, (b[3] - b[1]) * t.s + 12]; x.setLineDash([6 / z, 5 / z]); x.lineWidth = 1.8 / z; x.strokeStyle = '#4a6bff'; x.strokeRect(...c); x.setLineDash([]); x.fillStyle = '#4a6bff'; x.beginPath(); x.arc(c[0] + c[2], c[1] + c[3], 8 / z, 0, 7); x.fill(); }
}
function change(P, rem, add, noUndo) { // rem/add: Objekte; gleiche id = geändert
  const ids = new Set([...rem, ...add].map(i => i.id)); P.items = P.items.filter(i => !ids.has(i.id)).concat(add).sort((a, b) => a.z - b.z);
  if (!noUndo) { undo.push({ P, rem, add }); if (undo.length > 200) undo.shift(); redo = []; } mod(P); bars();
}
function mod(P) { P.dirty = true; inval(P); clearTimeout(P.t); P.t = setTimeout(() => savePage(P), 700); touchNote(); }
function savePage(P) {
  if (!note) return; clearTimeout(P.t); const coll = nPath(note.id) + '/pages/'; const ch = [[]]; let size = 0;
  for (const i of P.items) { const o = pack(i), l = JSON.stringify(o).length * (o.k === 't' ? 3 : 1); if (size + l > 90000 && ch[ch.length - 1].length) { ch.push([]); size = 0; } ch[ch.length - 1].push(o); size += l; }
  const raw = ch.map(c => JSON.stringify(c)); raw.forEach((r, i) => { if (r !== P.raw[i]) write(coll + P.m.id + '-' + i, { page: P.m.id, i, u: Date.now(), items: ch[i] }); });
  for (let i = raw.length; i < P.raw.length; i++) write(coll + P.m.id + '-' + i, null);
  P.raw = raw; P.key = raw.join('|'); P.dirty = false;
}
function step(from, to) { commitText(); drop(); const o = from.pop(); if (!o) return bars(); if (o.pages) { const cur = note.pages; note.pages = o.pages; to.push({ pages: cur }); layout(); touchNote(); } else { change(o.P, o.add, o.rem, true); to.push({ P: o.P, rem: o.add, add: o.rem }); if (P4.includes(o.P)) { const r = o.P.el.getBoundingClientRect(), s = stage.getBoundingClientRect(); if (r.bottom < s.top || r.top > s.bottom) o.P.el.scrollIntoView(); } } bars(); }
const setPages = p => { drop(); undo.push({ pages: note.pages }); redo = []; note.pages = p; layout(); touchNote(); bars(); };
function addPage(at) { const l = note.pages[Math.max(0, at - 1)], m = { id: 'p' + uid(), paper: l?.paper || 'line', tone: l?.tone || 'w', w: 794, h: 1123 }; setPages([...note.pages.slice(0, at), m, ...note.pages.slice(at)]); P4[at].el.scrollIntoView({ block: 'start' }); }
function cur() { const r = stage.getBoundingClientRect(), y = r.top + r.height / 2; let b = P4[0], d = 1e9; for (const P of P4) { const q = P.el.getBoundingClientRect(), e = y < q.top ? q.top - y : y > q.bottom ? y - q.bottom : 0; if (e < d) { d = e; b = P; } } return b; }
function zoom(nz, cx, cy) { nz = clamp(nz, .25, 5); const s = stage.getBoundingClientRect(); cx ??= s.left + s.width / 2; cy ??= s.top + s.height / 2; const P = P4.find(p => { const r = p.el.getBoundingClientRect(); return cy <= r.bottom + 18; }) || P4[P4.length - 1]; const a = P.el.getBoundingClientRect(), fx = (cx - a.left) / a.width, fy = (cy - a.top) / a.height; z = nz; sizes(); const b = P.el.getBoundingClientRect(); stage.scrollLeft += b.left + fx * b.width - cx; stage.scrollTop += b.top + fy * b.height - cy; if (editing) placeText(); }
const fit = () => zoom(clamp((stage.clientWidth - 32) / 794, .25, 1.35));
$('zo').onclick = () => zoom(z / 1.2); $('zi').onclick = () => zoom(z * 1.2); $('zv').onclick = fit;
stage.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(z * Math.exp(-e.deltaY * .008), e.clientX, e.clientY); } }, { passive: false });

/* Eingabe */
const touches = new Map(); let penAt = 0, pinch = null, pan = null, inert = 0;
const at = (P, e) => { const r = P.el.getBoundingClientRect(); return [(e.clientX - r.left) / z, (e.clientY - r.top) / z]; };
for (const t of ['touchstart', 'touchmove']) stage.addEventListener(t, e => { if (e.cancelable && !e.target.closest('button,textarea')) e.preventDefault(); }, { passive: false });
function abort() { if (!g) return; const P = g.P; clearTimeout(g.hold); if (g.kind === 'erase' && g.orig) { P.items = g.orig; inval(P); } if (sel) sel.t = null; g = null; live(P); }
stage.addEventListener('pointerdown', e => {
  if (e.target.closest('button,textarea')) return; const P = e.target.closest('.page')?.P;
  cancelAnimationFrame(inert);
  if (e.pointerType === 'touch') {
    if (g?.pen || performance.now() - penAt < 400) return; // Handballen
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) { abort(); pan = null; const [a, b] = [...touches.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; return; }
    if (touches.size > 2) return;
    if (S.finger === false && S.tool !== 'text') { pan = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, vx: 0, vy: 0, t: performance.now(), P }; return; }
  }
  if (e.pointerType === 'pen') { penAt = performance.now(); touches.clear(); pan = pinch = null; if (S.finger === null) { S.finger = false; keep(); toast('Stift erkannt: Mit dem Finger verschiebst du jetzt die Seite.'); } }
  if (e.button === 1 || S.tool === 'hand' || !P) { if (e.pointerType === 'mouse' && !P && e.target !== stage && e.target !== sheets) return; if (e.button === 1) e.preventDefault(); if (!P) { commitText(); drop(); } pan = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, vx: 0, vy: 0, t: performance.now(), P }; try { stage.setPointerCapture(e.pointerId); } catch {} return; }
  if (e.button !== 0 && e.button !== 5) return; if (editing) { commitText(); return; } if (locked) return toast('Die Seiten werden noch geladen …');
  if (document.activeElement !== document.body) document.activeElement.blur?.();
  try { stage.setPointerCapture(e.pointerId); } catch {}
  const [x, y] = at(P, e), t = e.button === 5 || e.buttons & 32 ? 'er' : S.tool; g = { P, id: e.pointerId, pen: e.pointerType === 'pen', x, y, x0: x, y0: y };
  if (t === 'pen' || t === 'hl') {
    const o = S[t]; g.it = { id: uid(), z: zNext(), k: 's', b: t === 'hl' ? 'h' : o.b, c: o.c, w: o.w, pts: [x, y, g.pen ? e.pressure || .3 : .45] };
    if (recd) { g.it.r = recd.id; g.it.t = Math.round(performance.now() - recd.t0); } g.v = .45; g.lt = e.timeStamp; g.kind = 'draw'; live(P);
  } else if (t === 'er') { g.kind = 'erase'; g.orig = P.items; erase(P, x, y); live(P); }
  else if (t === 'lasso') {
    if (sel?.P === P) { const b = sel.box; if (Math.hypot(x - b[2] - 6, y - b[3] - 6) < 24 / z) g.kind = 'scale'; else if (x > b[0] - 8 && x < b[2] + 8 && y > b[1] - 8 && y < b[3] + 8) g.kind = 'move'; }
    if (!g.kind) { drop(); g.kind = 'lasso'; g.poly = [[x, y]]; }
  } else g.kind = 'tap';
});
stage.addEventListener('pointermove', e => {
  if (e.pointerType === 'touch' && touches.has(e.pointerId)) { touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch) { if (touches.size < 2) return; const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2; stage.scrollLeft -= x - pinch.x; stage.scrollTop -= y - pinch.y; pinch.x = x; pinch.y = y; zoom(pinch.z * d / pinch.d, x, y); return; } }
  if (pan) { const dx = e.clientX - pan.x, dy = e.clientY - pan.y, n = performance.now(), dt = Math.max(1, n - pan.t); stage.scrollLeft -= dx; stage.scrollTop -= dy; pan.vx = .7 * dx / dt + .3 * pan.vx; pan.vy = .7 * dy / dt + .3 * pan.vy; pan.x = e.clientX; pan.y = e.clientY; pan.t = n; return; }
  if (!g || g.id !== e.pointerId) return; const P = g.P; if (g.pen) penAt = performance.now(); const [x, y] = at(P, e);
  if (g.kind === 'draw') {
    if (g.snap) return; const ev = e.getCoalescedEvents?.() || []; for (const c of ev.length ? ev : [e]) add(c);
    if (Math.hypot(x - g.x, y - g.y) > 3 / z) { g.x = x; g.y = y; clearTimeout(g.hold); g.hold = setTimeout(() => { if (!g?.it) return; const s = g.it.b === 'h' ? line(g.it.pts) : shape(g.it.pts); if (s) { g.it = { ...g.it, pts: s, s: 1 }; g.snap = 1; live(P); } }, 550); }
  } else if (g.kind === 'erase') { const n = Math.ceil(Math.hypot(x - g.x, y - g.y) / (S.er.w * .6)) || 1; for (let i = 1; i <= n; i++) erase(P, g.x + (x - g.x) * i / n, g.y + (y - g.y) * i / n); g.x = x; g.y = y; }
  else if (g.kind === 'lasso') g.poly.push([x, y]);
  else if (g.kind === 'move') sel.t = { dx: x - g.x0, dy: y - g.y0, s: 1 };
  else if (g.kind === 'scale') { const b = sel.box, w = b[2] - b[0], h = b[3] - b[1]; sel.t = { dx: 0, dy: 0, s: clamp(((x - b[0]) * w + (y - b[1]) * h) / (w * w + h * h), .1, 10) }; }
  if (!g.q) { g.q = 1; const G = g; requestAnimationFrame(() => { G.q = 0; if (g === G) live(P); }); }
});
const line = p => { const n = p.length; return n < 6 ? null : [p[0], p[1], .5, p[n - 3], Math.abs(p[n - 2] - p[1]) < Math.abs(p[n - 3] - p[0]) * .08 ? p[1] : p[n - 2], .5]; };
function add(c) { const p = g.it.pts, n = p.length, [x, y] = at(g.P, c), lx = p[n - 3], ly = p[n - 2], d = Math.hypot(x - lx, y - ly); if (d < .4 / Math.min(1, z)) return; let pr;
  if (g.pen && c.pressure) pr = p[n - 1] * .5 + c.pressure * .5; else { const v = d / Math.max(1, c.timeStamp - g.lt); g.v += (clamp(.72 - v * .22, .18, .72) - g.v) * .2; pr = g.v; } g.lt = c.timeStamp; const f = .72; p.push(lx + (x - lx) * f, ly + (y - ly) * f, pr); }
function erase(P, x, y) { let ch = false; const r = S.er.w, o = []; for (const i of P.items) if (i.k === 's' && hit(i, x, y, r)) { ch = true; if (S.er.m === 'p') o.push(...cut(i, x, y, r)); } else o.push(i); if (ch) { P.items = o; inval(P); } }
const inside = (poly, x, y) => { let r = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [c, d] = poly[j]; if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) r = !r; } return r; };
function up(e) {
  const t = touches.delete(e.pointerId); if (pinch) { if (touches.size < 2) pinch = null; if (touches.size) { touches.clear(); } return; }
  if (pan) { const p = pan; pan = null; if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 6) { if (p.P) tapAt(p.P, ...at(p.P, e)); return; } if (performance.now() - p.t > 60 || t === false) return; let vx = p.vx * 16, vy = p.vy * 16; const f = () => { stage.scrollLeft -= vx; stage.scrollTop -= vy; vx *= .95; vy *= .95; if (Math.hypot(vx, vy) > .4) inert = requestAnimationFrame(f); }; f(); return; }
  if (!g || g.id !== e.pointerId) return; const G = g, P = g.P; clearTimeout(g.hold); if (G.pen) penAt = performance.now();
  if (G.kind === 'draw') { if (!G.snap && e.type === 'pointerup') { const [x, y] = at(P, e), p = G.it.pts; if (Math.hypot(x - p[p.length - 3], y - p[p.length - 2]) > .3) p.push(x, y, p[p.length - 1]); } g = null; change(P, [], [{ ...G.it, pts: G.it.s ? G.it.pts : simplify(G.it.pts) }]); }
  else if (G.kind === 'erase') { g = null; const now = new Set(P.items), was = new Set(G.orig), rem = G.orig.filter(i => !now.has(i)), ad = P.items.filter(i => !was.has(i)); P.items = G.orig; if (rem.length) change(P, rem, ad); else live(P); }
  else if (G.kind === 'lasso') { g = null; const small = G.poly.every(([a, b]) => Math.hypot(a - G.x0, b - G.y0) < 6 / z); let it;
    if (small) { it = [...P.items].sort((a, b) => layer(b) - layer(a) || b.z - a.z).filter(i => hit(i, G.x0, G.y0, 8 / z)).slice(0, 1); }
    else it = P.items.filter(i => { if (i.k !== 's') { const b = box(i); return inside(G.poly, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2); } let c = 0; const n = i.pts.length / 3; for (let j = 0; j < n; j++) if (inside(G.poly, i.pts[j * 3], i.pts[j * 3 + 1])) c++; return c > n * .5; });
    it.length ? pick(P, it) : live(P); }
  else if (G.kind === 'move' || G.kind === 'scale') { g = null; const t = sel.t; sel.t = null; if (t && (Math.hypot(t.dx, t.dy) > .5 || t.s !== 1)) { const b = sel.box, old = sel.items, nw = old.map(i => move(i, t.dx, t.dy, t.s, b[0], b[1])); sel.items = nw; sel.box = union(nw); change(P, old, nw); } live(P); }
  else { g = null; textAt(P, G.x0, G.y0); }
}
stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', e => { touches.delete(e.pointerId); pinch = pan = null; if (g?.id === e.pointerId) g.kind === 'draw' && g.pen && g.it.pts.length > 9 ? up(e) : abort(); });
function tapAt(P, x, y) { const i = [...P.items].reverse().find(i => i.r && hit(i, x, y, 8 / z)); if (i && note.recs.some(r => r.id === i.r)) startPlay(i.r, i.t / 1000 - .5); }
function pick(P, items) { drop(); sel = { P, items, box: union(items) }; inval(P); opts(); }
function drop() { if (!sel) return; const P = sel.P; sel = null; inval(P); opts(); }
function selDo(a) {
  if (a === 'paste') { if (!clip) return; const P = cur(), off = P.items.some(i => clip.some(c => c.src === i.id)) ? 24 : 0, n = clip.map(({ src, ...i }) => ({ ...move(i, off, off), id: uid(), z: zNext(), r: undefined, t: undefined })); const b = union(n); const dy = b[1] > P.m.h - 20 ? 40 - b[1] : 0; const m = dy ? n.map(i => move(i, 0, dy)) : n; change(P, [], m); tool('lasso'); return pick(P, m); }
  if (!sel) return; const { P, items } = sel;
  if (a === 'copy' || a === 'cut') { clip = items.map(i => ({ ...i, src: i.id })); toast(a === 'cut' ? 'Ausgeschnitten.' : 'Kopiert. Auf jeder Seite einfügbar.'); }
  if (a === 'dup') { const n = items.map(i => ({ ...move(i, 24, 24), id: uid(), z: zNext() })); change(P, [], n); pick(P, n); }
  if (a === 'del' || a === 'cut') { sel = null; change(P, items, []); } opts();
}

/* Text */
function textAt(P, x, y) { const o = [...P.items].reverse().find(i => i.k === 't' && hit(i, x, y, 4)); const i = o ? { ...o } : { id: uid(), z: zNext(), k: 't', x: clamp(x, 8, P.m.w - 80), y: Math.max(0, y - S.text.f * .67), w: 0, c: S.text.c, f: S.text.f, bold: S.text.bold, v: '' }; if (!o) { i.w = Math.min(420, P.m.w - i.x - 16); if (recd) { i.r = recd.id; i.t = Math.round(performance.now() - recd.t0); } }
  const el = document.createElement('textarea'); el.id = 'tx'; el.ariaLabel = 'Textfeld'; el.value = i.v; editing = { P, i, el, old: o }; P.el.append(el); placeText(); el.oninput = placeText; el.onkeydown = e => { if (e.key === 'Escape') commitText(); e.stopPropagation(); }; el.focus(); inval(P); opts(); }
function placeText() { const { i, el, P } = editing; Object.assign(el.style, { left: i.x * z + 'px', top: i.y * z + 'px', width: i.w + 2 + 'px', fontSize: i.f + 'px', fontWeight: i.bold ? 700 : 400, color: inkCol(i.c, P.m), transform: `scale(${z})` }); el.style.height = 'auto'; el.style.height = Math.max(el.scrollHeight + 3, i.f * 1.4) + 'px'; }
function commitText() { if (!editing) return; const { P, i, el, old } = editing; editing = null; i.v = el.value.trimEnd(); el.remove(); const same = old && JSON.stringify(old) === JSON.stringify(i); if (!same && (i.v || old)) change(P, old ? [old] : [], i.v ? [i] : []); else inval(P); }

/* Leisten */
const TOOLS = [['hand', 'Verschieben und lesen', 'H'], ['pen', 'Stift', 'P'], ['hl', 'Textmarker', 'M'], ['er', 'Radierer', 'E'], ['lasso', 'Auswählen', 'L'], ['text', 'Text', 'T']];
const btn = (id, i, l, k = '') => `<button id="${id}" aria-label="${l}" title="${l}${k ? ' (' + k + ')' : ''}">${ic(i)}</button>`;
function toolbar() {
  $('tools').innerHTML = btn('bBack', 'back', 'Zum Regal') + btn('bPages', 'pages', 'Seitenübersicht') + '<input type="text" id="title" aria-label="Titel" maxlength="80">' + btn('bUndo', 'undo', 'Rückgängig', 'Strg Z') + btn('bRedo', 'redo', 'Wiederholen', 'Strg Y') + '<span class="sep"></span>' + TOOLS.map(([t, l, k]) => btn('t-' + t, t, l, k)).join('') + '<span class="sep"></span>' + btn('bImg', 'img', 'Bild einfügen') + btn('bMic', 'mic', 'Ton aufnehmen') + btn('bMore', 'dots', 'Mehr') + '<span id="stat"></span>';
  $('title').value = note.title; $('title').oninput = e => { note.title = e.target.value.trim() || 'Ohne Titel'; touchNote(); }; $('title').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
  $('bBack').onclick = () => go(''); $('bUndo').onclick = () => step(undo, redo); $('bRedo').onclick = () => step(redo, undo); for (const [t] of TOOLS) $('t-' + t).onclick = () => tool(t);
  $('bImg').onclick = () => $('fImg').click(); $('bMic').onclick = () => recd ? stopRec() : startRec(); $('bMore').onclick = more; $('bPages').onclick = () => { $('panel').hidden = !$('panel').hidden; if (!$('panel').hidden) panel(); }; bars(); opts();
}
function bars() { if (!note) return; $('bUndo').disabled = !undo.length; $('bRedo').disabled = !redo.length; for (const [t] of TOOLS) { $('t-' + t).className = S.tool === t ? 'on' : ''; $('t-' + t).ariaPressed = S.tool === t; } }
function tool(t) { commitText(); if (t !== 'lasso') drop(); S.tool = t; keep(); bars(); opts(); for (const P of P4) P.el.classList.toggle('hand', t === 'hand'); }
const INK = [['ink', 'Tinte'], ['#1f45d6', 'Blau'], ['#e0303f', 'Rot'], ['#12875a', 'Grün'], ['#f08c00', 'Orange'], ['#7b3fd1', 'Violett']], HL = [['#ffe14a', 'Gelb'], ['#a8f0a0', 'Grün'], ['#ffb3d1', 'Rosa'], ['#a5dcff', 'Hellblau'], ['#ffcb8a', 'Orange']];
function opts() {
  if (!note) return; const o = $('opts'), t = S.tool;
  const cols = (l, c) => l.map(([v, n]) => `<button class="sw ${v === c ? 'on' : ''}" data-c="${v}" aria-label="${n}" title="${n}"><i style="--c:${v === 'ink' ? 'var(--tink)' : v}"></i></button>`).join('') + `<label class="cc" title="Eigene Farbe" ${l.some(q => q[0] === c) ? '' : 'style="box-shadow:inset 0 0 0 3px var(--acc);border-radius:50%"'}><i></i><input type="color" id="cc" aria-label="Eigene Farbe" value="${/^#/.test(c) ? c : '#17181d'}"></label><span class="sep"></span>`;
  const wid = (l, w) => l.map(v => `<button class="wd ${v === w ? 'on' : ''}" data-w="${v}" aria-label="Stärke ${v}"><i style="height:${clamp(v, 1.5, 24)}px"></i></button>`).join('');
  const act = (a, l, on) => `<button class="w ${on ? 'on' : ''}" data-a="${a}">${l}</button>`;
  o.innerHTML = locked ? '<p>Seiten werden geladen …</p>' : sel ? act('copy', 'Kopieren') + act('cut', 'Ausschneiden') + act('dup', 'Duplizieren') + act('del', 'Löschen') + '<span class="sep"></span>' + cols(INK, sel.items.length === 1 ? sel.items[0].c || '' : '') :
    t === 'pen' ? act('f', 'Füller', S.pen.b === 'f') + act('b', 'Kugelschreiber', S.pen.b === 'b') + '<span class="sep"></span>' + cols(INK, S.pen.c) + wid([1.5, 3, 5, 8], S.pen.w) :
    t === 'hl' ? cols(HL, S.hl.c) + wid([12, 20, 30], S.hl.w) :
    t === 'er' ? act('o', 'Ganze Striche', S.er.m === 'o') + act('p', 'Präzise', S.er.m === 'p') + '<span class="sep"></span>' + wid([6, 14, 28], S.er.w) :
    t === 'text' ? cols(INK, (editing?.i || S.text).c) + [14, 20, 28, 40].map(f => act('s' + f, f, (editing?.i || S.text).f === f)).join('') + act('bold', 'Fett', (editing?.i || S.text).bold) :
    t === 'lasso' ? '<p>Umkreise etwas oder tippe es an.</p>' + (clip ? act('paste', 'Einfügen') : '') : `<p>Ziehen verschiebt die Seite.${note.recs.length ? ' Antippen spielt den Ton zur Notiz.' : ''}</p>`;
  if ($('cc')) $('cc').onchange = e => setCol(e.target.value);
}
function setCol(c) { if (sel) { const P = sel.P, old = sel.items, n = old.map(i => i.k === 'i' ? i : { ...i, c }); sel.items = n; change(P, old, n); } else if (S.tool === 'text') { S.text.c = c; if (editing) { editing.i.c = c; placeText(); } } else S[S.tool].c = c; keep(); opts(); }
$('opts').addEventListener('pointerdown', e => { if (editing && e.target.closest('button')) e.preventDefault(); }); $('opts').addEventListener('mousedown', e => { if (editing && e.target.closest('button')) e.preventDefault(); });
$('opts').onclick = e => { const b = e.target.closest('button'); if (!b) return; const { c, w, a } = b.dataset; if (c) return setCol(c); if (w) S[S.tool].w = +w; if (a) { if (sel || a === 'paste') return selDo(a); if (S.tool === 'pen') S.pen.b = a; if (S.tool === 'er') S.er.m = a; if (S.tool === 'text') { const k = editing?.i || S.text; if (a === 'bold') S.text.bold = k.bold = !k.bold; else S.text.f = k.f = +a.slice(1); if (editing) placeText(); } } keep(); opts(); };
function more() {
  const P = cur();
  modal(`<h3>Seite ${P4.indexOf(P) + 1}</h3><form>${P.m.pdf ? '' : `<fieldset><legend>Papier</legend>${radios('paper', PAP, P.m.paper)}</fieldset><fieldset><legend>Papierfarbe</legend>${radios('tone', TON, P.m.tone)}</fieldset><label><input type="checkbox" id="mAll" name="all"> Für alle Seiten übernehmen</label><button class="pri">Papier übernehmen</button>`}
  <div class="menu"><button type="button" id="mIns">Leere Seite dahinter einfügen</button><button type="button" id="mPdf">PDF-Seiten anhängen</button><button type="button" id="mExp">Als PDF exportieren</button><button type="button" id="mFin">Mit dem Finger ${S.finger === false ? 'schreiben' : 'nur verschieben'}</button><button type="button" id="mSet">Umbenennen, Fach und Einband</button><button type="button" data-x>Schließen</button></div></form>`,
    d => { if (d.paper) setPages(note.pages.map(m => (d.all || m.id === P.m.id) && !m.pdf ? { ...m, paper: d.paper, tone: d.tone } : m)); P4.forEach(inval); });
  const on = (id, f) => $(id).onclick = () => { dlg.close(); f(); };
  on('mIns', () => addPage(P4.indexOf(P) + 1)); on('mPdf', () => $('fPdf').click()); on('mExp', exportPdf); on('mFin', () => { S.finger = S.finger === false; keep(); toast(S.finger ? 'Ein Finger schreibt, zwei Finger verschieben und zoomen.' : 'Der Finger verschiebt, der Stift schreibt.'); });
  on('mSet', () => { persistNote(); const id = note.id; noteDlg(notes.get(id)); const f = dlg.querySelector('form'), s = f.onsubmit; f.onsubmit = e => { s(e); const n = notes.get(id); if (note?.id === id) { note.title = n.title; $('title').value = n.title; } }; });
}
let po;
function panel() {
  const p = $('panel'); po?.disconnect(); po = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { po.unobserve(e.target); thumb(e.target); } }, { root: p, rootMargin: '300px' });
  p.replaceChildren(...P4.map((P, i) => { const d = document.createElement('div'); d.P = P; d.innerHTML = `<button class="th" aria-label="Zu Seite ${i + 1}"><canvas width="320" height="${Math.round(320 * P.m.h / P.m.w)}"></canvas></button><div class="r">${i + 1} ${btn('', 'up', 'Nach oben')}${btn('', 'down', 'Nach unten')}${btn('', 'bin', 'Seite löschen')}</div>`; const [t, u, w, x] = d.querySelectorAll('button'), l = note.pages; u.disabled = !i; w.disabled = i === l.length - 1; x.disabled = l.length < 2;
    const sw = (a, b) => { const c = [...l]; [c[a], c[b]] = [c[b], c[a]]; setPages(c); }; t.onclick = () => { P.el.scrollIntoView(); if (innerWidth <= 720) p.hidden = true; }; u.onclick = () => sw(i, i - 1); w.onclick = () => sw(i, i + 1); x.onclick = () => { setPages(l.filter(m => m !== P.m)); toast('Seite gelöscht.', 'Rückgängig', () => step(undo, redo)); }; po.observe(d); return d; })); mark();
}
function mark() { if (!note) return; const c = cur(); for (const d of $('panel').children) d.className = d.P === c ? 'on' : ''; }
async function thumb(d) { const P = d.P, c = d.querySelector('canvas'), x = c.getContext('2d'), k = 320 / P.m.w; x.setTransform(k, 0, 0, k, 0, 0); let bg = P.bg?.c; if (P.m.pdf && !bg) bg = await bgOf(P.m, k).catch(() => null); await Promise.all(P.items.filter(i => i.k === 'i').map(i => loadImg(i.a).p)); paint(x, P, null, bg); }

/* Bilder und PDF */
async function addImg(f, P = cur()) {
  if (!note || locked) return; toast('Bild wird eingefügt …');
  try { const u = URL.createObjectURL(f), m = new Image(); await new Promise((r, j) => { m.onload = r; m.onerror = () => j({ message: 'Dieses Bildformat kann der Browser nicht lesen.' }); m.src = u; }); let b = f, w = m.naturalWidth || 600, h = m.naturalHeight || 600;
    if (Math.max(w, h) > 1800 || f.size > 1.5e6 || !/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { const s = Math.min(1, 1800 / Math.max(w, h)), c = document.createElement('canvas'); c.width = w * s; c.height = h * s; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(m, 0, 0, c.width, c.height); b = await new Promise(r => c.toBlob(r, 'image/jpeg', .85)); }
    const n = note, a = await putBlob(b); if (note !== n) return; const W = Math.min(P.m.w * .6, w), H = W * h / w, s = Math.min(1, P.m.h * .7 / H), pr = P.el.getBoundingClientRect(), sr = stage.getBoundingClientRect(), cy = clamp((sr.top + sr.height / 2 - pr.top) / z, H * s / 2 + 10, P.m.h - H * s / 2 - 10);
    const i = { id: uid(), z: zNext(), k: 'i', a, x: (P.m.w - W * s) / 2, y: cy - H * s / 2, w: W * s, h: H * s }; change(P, [], [i]); tool('lasso'); pick(P, [i]); $('toast').hidden = true; URL.revokeObjectURL(u);
  } catch (e) { toast('Bild nicht eingefügt. ' + why(e)); }
}
$('fImg').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) addImg(f); };
$('fPdf').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) addPdf(f); };
async function addPdf(f) {
  if (f.size > 32 * 1048576) return toast('Die PDF ist zu groß (höchstens 32 MB).'); if (note && locked) return; const into = note; toast('PDF wird gelesen …');
  try { const d = await openPdf(await f.arrayBuffer()), pages = []; let text = ''; const ref = await putBlob(f, 'application/pdf');
    for (let n = 1; n <= d.numPages; n++) { const p = await d.getPage(n), v = p.getViewport({ scale: 1 }); pages.push({ id: 'p' + uid(), pdf: ref, n, w: 794, h: Math.round(794 * v.height / v.width) }); if (text.length < 40000) text += (await p.getTextContent().catch(() => ({ items: [] }))).items.map(i => i.str).join(' ') + ' '; if (n % 20 === 0) toast(`PDF wird gelesen: Seite ${n} von ${d.numPages}`); }
    d.destroy(); text = text.slice(0, 40000);
    if (into) { if (note !== into) return; const at = P4.length; note.pdfs = [...note.pdfs || [], ref]; note.pdfText = ((note.pdfText || '') + ' ' + text).slice(0, 40000); setPages([...note.pages, ...pages]); P4[at].el.scrollIntoView(); }
    else { const t = { id: 'n' + uid(), title: f.name.replace(/\.pdf$/i, '').slice(0, 80) || 'PDF', subject: subj.has(view) ? view : '', color: COV[notes.size % COV.length], cr: Date.now(), pages, recs: [], pdfs: [ref], pdfText: text }; saveNote(t); fresh = t.id; go(t.id); }
    toast(`${pages.length} ${pages.length === 1 ? 'Seite' : 'Seiten'} importiert.`);
  } catch (e) { toast('PDF nicht importiert. ' + (e?.name === 'PasswordException' ? 'Sie ist mit einem Passwort geschützt.' : e?.name === 'InvalidPDFException' ? 'Die Datei ist keine gültige PDF.' : why(e))); }
}
async function exportPdf() {
  commitText(); drop(); const n = note, title = n.title; if (!dl) return toast('Der Export ist in dieser Ansicht nicht verfügbar.');
  try { toast('PDF wird erstellt …'); await lib(CDN + 'jspdf/2.5.1/jspdf.umd.min.js'); let doc; const pl = play; play = null;
    for (const [k, P] of [...P4].entries()) { if (k % 5 === 4) toast(`PDF wird erstellt: Seite ${k + 1} von ${P4.length}`); const c = document.createElement('canvas'), s = 2, W = P.m.w * .75, H = P.m.h * .75; c.width = P.m.w * s; c.height = P.m.h * s; const x = c.getContext('2d'); x.scale(s, s); await Promise.all(P.items.filter(i => i.k === 'i').map(i => loadImg(i.a).p)); paint(x, P, null, P.m.pdf ? await bgOf(P.m, s) : null);
      const o = W > H ? 'l' : 'p'; if (!doc) doc = new jspdf.jsPDF({ unit: 'pt', format: [W, H], orientation: o, compress: true }); else doc.addPage([W, H], o); doc.addImage(c.toDataURL('image/jpeg', .88), 'JPEG', 0, 0, W, H); c.width = 0; }
    play = pl; await dl.save({ filename: (title.replace(/[\\/:*?"<>|]/g, '-') || 'Notizbuch') + '.pdf', data: doc.output('blob') }); toast('PDF exportiert.');
  } catch (e) { toast(e?.code === 'declined' ? 'Export abgebrochen.' : 'PDF nicht erstellt. ' + why(e)); }
}
stage.addEventListener('dragover', e => e.preventDefault()); addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (!f || !loaded) return; if (f.type === 'application/pdf') addPdf(f); else if (/^image\//.test(f.type) && note) addImg(f, e.target.closest?.('.page')?.P); });
addEventListener('paste', e => { if (!note || e.target.closest?.('input,textarea')) return; const f = [...e.clipboardData.files].find(f => /^image\//.test(f.type)); if (f) { e.preventDefault(); addImg(f); } else if (clip) selDo('paste'); });

/* Ton */
let recd = null, au = null, play = null; const ms = s => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const late = i => !!play && i.r === play.id && i.t / 1000 > play.t;
async function startRec() {
  if (locked) return; commitText(); for (const P of P4) if (P.dirty) savePage(P); persistNote(); flushAll(); let st; const own = note;
  try { if (!window.MediaRecorder) throw 0; st = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { return toast(e?.name === 'NotFoundError' ? 'Kein Mikrofon gefunden.' : 'Das Mikrofon ist hier nicht freigegeben. Erlaube es in den iPad-Einstellungen für diese App oder für Safari.'); }
  if (note !== own) return st.getTracks().forEach(t => t.stop());
  if (au) { au.pause(); play = null; P4.forEach(inval); }
  const type = ['audio/webm;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t)), mr = new MediaRecorder(st, { mimeType: type, audioBitsPerSecond: 32000 }), ch = [], id = 'r' + uid();
  const R = recd = { id, mr, t0: performance.now() }; mr.ondataavailable = e => e.data.size && ch.push(e.data);
  mr.onstop = async () => { st.getTracks().forEach(t => t.stop()); clearInterval(R.iv); const d = (performance.now() - R.t0) / 1000; if (recd === R) recd = null; if (note === own) { $('bMic').className = ''; recBar(); toast('Aufnahme wird gespeichert …'); }
    const mt = /webm/.test(type) ? 'video/webm' : 'video/mp4', b = new Blob(ch, { type: mt }); let a, only; try { a = await putBlob(b, mt); } catch { a = 'l:' + uid(); only = 1; await kv.set('blob:' + a, b).catch(() => {}); }
    const r = { id, a, d, at: Date.now() - d * 1000 }; if (note === own) { note.recs.push(r); persistNote(); recBar(); opts(); } else { const n = notes.get(own.id); if (n) saveNote({ ...n, recs: [...n.recs || [], r] }); } toast(only && cloud ? 'Aufnahme nur auf diesem Gerät gespeichert, der Upload hat nicht geklappt.' : 'Aufnahme gespeichert.'); };
  mr.start(4000); $('bMic').className = 'on'; R.iv = setInterval(() => { const s = (performance.now() - R.t0) / 1000; if ($('rt')) $('rt').textContent = ms(s); if (s > 6600) { stopRec(); toast('Nach 110 Minuten endet eine Aufnahme. Starte einfach die nächste.'); } }, 500); recBar();
}
function stopRec() { const r = recd; recd = null; r.mr.stop(); }
function recBar() {
  const b = $('rec'); if (!note) return b.hidden = true; b.hidden = !recd && !note.recs.length;
  if (recd) { b.innerHTML = '<i class="dot"></i><span id="rt">0:00</span>' + btn('rs', 'stop', 'Aufnahme beenden'); $('rs').onclick = stopRec; return; }
  if (!note.recs.length) return; const c = note.recs.find(r => r.id === play?.id) || note.recs[note.recs.length - 1];
  b.innerHTML = btn('rp', au && !au.paused ? 'pause' : 'play', 'Abspielen oder anhalten') + `<input type="range" id="rr" min="0" step="0.1" max="${+c.d || 1}" value="${play ? play.t : 0}" aria-label="Position"><span id="rt">${ms(play ? play.t : c.d)}</span>` + (note.recs.length > 1 ? `<select id="rc" aria-label="Aufnahme wählen">${note.recs.map((r, i) => `<option value="${esc(r.id)}" ${r === c ? 'selected' : ''}>Aufnahme ${i + 1}</option>`).join('')}</select>` : '') + btn('rd', play ? 'x' : 'bin', play ? 'Wiedergabe beenden' : 'Aufnahme löschen');
  $('rp').onclick = () => au && play && !au.paused ? (au.pause(), recBar()) : startPlay(c.id, play && play.t < c.d - .3 ? play.t : 0); $('rr').oninput = e => startPlay(c.id, +e.target.value); if ($('rc')) $('rc').onchange = e => startPlay(e.target.value, 0);
  $('rd').onclick = () => play ? endPlay() : modal(`<h3>Aufnahme löschen?</h3><p>Die Notizen bleiben, der Ton ist danach weg.</p><form>${ends('Löschen')}</form>`, () => { note.recs = note.recs.filter(r => r !== c); delBlob(c.a); persistNote(); recBar(); opts(); });
}
function endPlay() { au?.pause(); play = null; P4.forEach(inval); recBar(); }
let tick = 0;
async function startPlay(id, t) {
  const r = note.recs.find(r => r.id === id), n = note; if (!r || recd) return; t = clamp(t, 0, r.d); const nw = au?.rid !== id; play = { id, t }; P4.forEach(inval);
  if (nw) { au?.pause(); au = new Audio(); au.rid = id; const a = au; a.onended = () => { if (au === a) endPlay(); };
    // iOS erlaubt play() nur direkt aus der Geste: darum erst starten, dann springen.
    try { a.src = r.a.startsWith('l:') ? await urlOf(r.a) : URL.createObjectURL(await getBlob(r.a)); } catch { au = null; endPlay(); return toast('Diese Aufnahme liegt nicht auf diesem Gerät.'); } if (note !== n || au !== a) return; }
  try { au.currentTime = play.t; await au.play(); } catch { toast('Tippe noch einmal auf Abspielen.'); } if (!note) return; recBar(); cancelAnimationFrame(tick);
  const f = () => { if (!play || !au || !note) return; const o = play.t; play.t = au.currentTime; if ($('rr')) { $('rr').value = play.t; $('rt').textContent = ms(play.t); } for (const P of P4) if (P.base && P.items.some(i => i.r === play.id && i.t / 1000 > Math.min(o, play.t) && i.t / 1000 <= Math.max(o, play.t))) inval(P); if (!au.paused) tick = requestAnimationFrame(f); }; f();
}

/* Tastatur */
addEventListener('keydown', e => {
  if (!note || dlg.open || e.target.closest?.('input,textarea,select')) return; const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey;
  if (c) { if (k === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); } else if (k === 'y') { e.preventDefault(); step(redo, undo); } else if (sel && 'cxd'.includes(k)) { e.preventDefault(); selDo({ c: 'copy', x: 'cut', d: 'dup' }[k]); } else if (k === '+' || k === '=') { e.preventDefault(); zoom(z * 1.2); } else if (k === '-') { e.preventDefault(); zoom(z / 1.2); } else if (k === '0') { e.preventDefault(); fit(); } return; }
  if (sel && (k === 'delete' || k === 'backspace')) { e.preventDefault(); selDo('del'); } else if (k === 'escape') drop(); else { const t = TOOLS.find(t => t[2].toLowerCase() === k); if (t) tool(t[0]); }
});
const leave = () => { if (note) { commitText(); for (const P of pagesMap.values()) if (P.dirty) savePage(P); if (noteDirty) persistNote(); } flushAll(); };
addEventListener('pagehide', leave); document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); }); addEventListener('online', flushAll);
let rw = 0; const ro = new ResizeObserver(() => { if (note && stage.clientWidth && Math.abs(stage.clientWidth - rw) > 60) { rw = stage.clientWidth; fit(); } else vis(); }); ro.observe(stage);

/* Start */
async function boot() {
  shelf(); document.fonts?.ready.then(() => P4.forEach(inval)); const C = window.claude;
  if (C?.use) { const t = setTimeout(() => banner('Die Verbindung zur Cloud dauert länger als üblich …'), 10000); const use = n => C.use(n).catch(() => null); let u; use('downloads').then(d => dl = d); use('assets').then(a => assets = a); [db, u] = await Promise.all([use('db'), use('user')]); const id = db && u ? await u.id() : null; assets = await use('assets'); clearTimeout(t); banner(''); if (id) { cloud = true; base = 'data/users/' + id; } }
  if (!cloud) { assets = null; dl = pwa; if (!installed) banner('Zum Installieren: in Safari auf Teilen tippen, dann „Zum Home-Bildschirm“. Lege deine Hefte erst danach in der installierten App an.'); }
  sub(base, (m, ok) => { if (ok) loaded = true; notes = new Map([...m].filter(([, n]) => n.pages).map(([id, n]) => [id, n]));
    if (note) { const n = notes.get(note.id); if (n && !noteDirty && !out.has(nPath(note.id)) && n.u > (note.u || 0)) { const pg = JSON.stringify(n.pages) !== JSON.stringify(note.pages); note = { ...n, pages: [...n.pages], recs: [...n.recs || []] }; if (document.activeElement !== $('title')) $('title').value = n.title; if (pg) { drop(); layout(); } if (!recd && !play) recBar(); } } else if (ok) route(); else shelf(); });
  sub(base + '/lists/subjects', m => { subj = m; if (!note) shelf(); });
  if (cloud) replayOutbox();
}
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
}
