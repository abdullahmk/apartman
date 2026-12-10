/* Veri katmanı: yerel kayıt, birleştirme, hesaplamalar */
(function (global) {
  'use strict';
  const APT = (global.APT = global.APT || {});
  const KEY = 'apt_db_v1';
  const DEFAULT_TEMPLATE =
    'Merhaba {sakin}, {apartman} {daire} numaralı daireye ait {dönem} aidatı ({tutar}) henüz ödenmemiş görünüyor. Müsait olduğunuzda ödeme yapabilirseniz sevinirim. Teşekkürler.';

  const clock = { today: () => new Date() };
  const pad = (n) => String(n).padStart(2, '0');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const nowMs = () => Date.now();
  /* bilgisayar saati geride olsa bile düzenleme, kaydın önceki sürümünden hep yeni sayılır */
  const stamp = (old) => Math.max(nowMs(), (Number(old) || 0) + 1);
  const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const MONTHS_SHORT = MONTHS; // kısaltma kullanılmaz: tam ay adları

  const ymOf = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1);
  const isoDate = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const curYm = () => ymOf(clock.today());
  function addMonths(p, n) {
    const [y, m] = p.split('-').map(Number);
    return ymOf(new Date(y, m - 1 + n, 1));
  }
  function monthsBetween(a, b) {
    const out = [];
    let p = a, g = 0;
    while (p <= b && g++ < 600) { out.push(p); p = addMonths(p, 1); }
    return out;
  }
  const monthName = (p) => MONTHS[Number(p.slice(5, 7)) - 1];
  const monthShort = (p) => MONTHS[Number(p.slice(5, 7)) - 1];
  const monthLabel = (p) => monthName(p) + ' ' + p.slice(0, 4);

  const nf = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
  function money(n) {
    const v = Math.round((Number(n) || 0) * 100) / 100;
    return (v < 0 ? '−' : '') + '₺' + nf.format(Math.abs(v));
  }
  function parseAmount(s) {
    let t = String(s == null ? '' : s).replace(/[₺\s]/g, '');
    if (!t) return NaN;
    if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const v = Number(t);
    return isFinite(v) ? v : NaN;
  }

  function emptyDb() {
    return {
      v: 1,
      settings: {
        u: 0, setupDone: false, apartmentName: '', monthlyDues: 1500, dueDay: 5,
        trackingStart: '', openingBalance: 0, reminderDay: 6, template: DEFAULT_TEMPLATE,
      },
      flats: [], tx: [], sent: [], tasks: [], users: [], log: [],
      meta: { lastSync: 0, dirty: false, forceOverwrite: false },
    };
  }
  function normalize(o) {
    const e = emptyDb();
    o = o || {};
    return {
      v: 1,
      settings: Object.assign(e.settings, o.settings || {}),
      flats: Array.isArray(o.flats) ? o.flats : [],
      tx: Array.isArray(o.tx) ? o.tx : [],
      sent: Array.isArray(o.sent) ? o.sent : [],
      tasks: Array.isArray(o.tasks) ? o.tasks : [],
      users: Array.isArray(o.users) ? o.users : [],
      log: Array.isArray(o.log) ? o.log : [],
      meta: Object.assign(e.meta, o.meta || {}),
    };
  }
  function load() {
    try {
      const s = global.localStorage.getItem(KEY);
      if (s) return normalize(JSON.parse(s));
    } catch (e) { /* bozuk kayıt: boş başla */ }
    return emptyDb();
  }

  let db = load();
  /* kategori listesi değişti: daha önce "Diğer" altında duran EFT masraflarını bir kez "EFT"ye al */
  (function migrateEft() {
    if (db.meta.migEft) return;
    let n = 0;
    db.tx.forEach((x) => {
      if (!x.del && x.type === 'gider' && x.category === 'Diğer' && /^EFT masraf/i.test(x.description || '')) { x.category = 'EFT'; x.u = Math.max(Date.now(), (Number(x.u) || 0) + 1); n++; }
    });
    db.meta.migEft = true;
    if (n) db.meta.dirty = true;
    try { global.localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* yer yok */ }
  })();
  /* ikinci tek seferlik düzeltme: delinatör ve kürek "Demirbaş"; açıklamasında EFT geçen havale ücretleri "EFT" */
  (function migrate2() {
    if (db.meta.mig2) return;
    let n = 0;
    db.tx.forEach((x) => {
      if (x.del || x.type !== 'gider') return;
      const d = x.description || '';
      let cat = null;
      if (/\beft\b/i.test(d)) cat = 'EFT';
      else if (/delinatör|kürek/i.test(d)) cat = 'Demirbaş';
      if (cat && x.category !== cat) { x.category = cat; x.u = Math.max(Date.now(), (Number(x.u) || 0) + 1); n++; }
    });
    db.meta.mig2 = true;
    if (n) db.meta.dirty = true;
    try { global.localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* yer yok */ }
  })();
  const listeners = [];
  const persist = () => { try { global.localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { console.error(e); } };
  const notify = () => listeners.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
  let rev = 0;
  function commit() { rev++; db.meta.dirty = true; persist(); notify(); }
  const revision = () => rev;
  const onChange = (f) => listeners.push(f);
  const get = () => db;
  const meta = () => db.meta;
  function markSynced(keepDirty) { if (!keepDirty) db.meta.dirty = false; db.meta.lastSync = nowMs(); db.meta.forceOverwrite = false; persist(); }
  function setMeta(p) { Object.assign(db.meta, p); persist(); }

  function serialize() {
    return { v: 1, settings: db.settings, flats: db.flats, tx: db.tx, sent: db.sent, tasks: db.tasks, users: db.users, log: db.log };
  }
  function mergeList(a, b) {
    const map = new Map();
    (a || []).concat(b || []).forEach((x) => {
      const p = map.get(x.id);
      if (!p || (x.u || 0) > (p.u || 0)) map.set(x.id, x);
    });
    return Array.from(map.values());
  }
  function merge(local, remote) {
    const l = normalize(local), r = normalize(remote);
    return {
      v: 1,
      settings: (r.settings.u || 0) > (l.settings.u || 0) ? r.settings : l.settings,
      flats: mergeList(l.flats, r.flats),
      tx: mergeList(l.tx, r.tx),
      sent: mergeList(l.sent, r.sent),
      tasks: mergeList(l.tasks, r.tasks),
      users: mergeList(l.users, r.users),
      log: mergeList(l.log, r.log),
    };
  }
  function replaceData(data, opts) {
    const n = normalize(data);
    db = { v: 1, settings: n.settings, flats: n.flats, tx: n.tx, sent: n.sent, tasks: n.tasks, users: n.users, log: n.log, meta: db.meta };
    if (opts && opts.dirty) db.meta.dirty = true;
    persist();
    notify();
  }
  function backupLocal(tag) {
    try { global.localStorage.setItem('apt_backup_' + tag, JSON.stringify({ at: new Date().toISOString(), data: serialize() })); } catch (e) { /* yer yok */ }
  }

  /* --- ayarlar --- */
  function updateSettings(p) { Object.assign(db.settings, p, { u: stamp(db.settings.u) }); commit(); }
  function setup(o) {
    const start = o.trackingStart || curYm().slice(0, 4) + '-01';
    db.flats = db.flats.filter((f) => f.del);
    for (let i = 1; i <= o.flatCount; i++) addFlatRaw({ no: String(i) });
    Object.assign(db.settings, {
      setupDone: true, apartmentName: o.apartmentName || 'Apartmanım', monthlyDues: o.monthlyDues,
      trackingStart: start, openingBalance: o.openingBalance || 0, u: nowMs(),
    });
    commit();
  }

  /* --- daireler --- */
  function addFlatRaw(f) {
    const o = Object.assign({
      id: uid(), no: '', name: '', role: 'Ev sahibi', phone: '', email: '', people: '', plate: '', moveIn: '',
      ownerName: '', ownerPhone: '', ownerUser: '', job: '', emergencyName: '', emergencyPhone: '', startMonth: '', noDues: false, manager: false, note: '', u: nowMs(),
    }, f);
    db.flats.push(o);
    return o;
  }
  function addFlat(f) { const o = addFlatRaw(f); commit(); return o; }
  function updateFlat(id, p) {
    const f = db.flats.find((x) => x.id === id);
    if (!f) return null;
    Object.assign(f, p, { u: stamp(f.u) });
    commit();
    return f;
  }
  const removeFlat = (id) => updateFlat(id, { del: true });
  const flats = () => db.flats.filter((f) => !f.del).sort((a, b) => String(a.no).localeCompare(String(b.no), 'tr', { numeric: true }));
  const flatById = (id) => db.flats.find((f) => f.id === id);

  /* --- gelir / gider --- */
  function addTx(t) {
    const o = Object.assign({ id: uid(), date: isoDate(clock.today()), type: 'gider', amount: 0, category: 'Diğer', description: '', u: nowMs() }, t);
    db.tx.push(o);
    commit();
    return o;
  }
  function updateTx(id, p) {
    const t = db.tx.find((x) => x.id === id);
    if (!t) return null;
    Object.assign(t, p, { u: stamp(t.u) });
    commit();
    return t;
  }
  const removeTx = (id) => updateTx(id, { del: true });
  const txs = () => db.tx.filter((t) => !t.del).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.u || 0) - (a.u || 0)));

  /* --- işler (apartman geneli yapılacaklar) --- */
  function addTask(t) {
    const o = Object.assign({ id: uid(), title: '', note: '', priority: 'normal', status: 'open', due: '', estimate: 0, suggestExpense: true, doneAt: '', expenseTxId: '', u: nowMs() }, t);
    db.tasks.push(o);
    commit();
    return o;
  }
  function updateTask(id, p) {
    const t = db.tasks.find((x) => x.id === id);
    if (!t) return null;
    Object.assign(t, p, { u: stamp(t.u) });
    commit();
    return t;
  }
  const removeTask = (id) => updateTask(id, { del: true });
  /* kullanıcı hesapları (sakin görünümü) ve işlem günlüğü */
  function addUser(x) { const o = Object.assign({ id: uid(), flatId: '', flatIds: [], username: '', role: 'Sakin', perms: {}, pv: '', resName: '', u: nowMs() }, x); db.users.push(o); commit(); return o; }
  function updateUser(id, p) { const t = db.users.find((y) => y.id === id); if (!t) return null; Object.assign(t, p, { u: stamp(t.u) }); commit(); return t; }
  const removeUser = (id) => updateUser(id, { del: true });
  const users = () => db.users.filter((y) => !y.del);
  const userById = (id) => db.users.find((y) => y.id === id && !y.del);
  function addLog(text) { db.log.push({ id: uid(), t: new Date().toISOString(), text, u: nowMs() }); if (db.log.length > 300) db.log = db.log.slice(-300); commit(); }
  const logs = () => db.log.slice().sort((a, b) => (a.t < b.t ? 1 : -1));
  const tasks = () => db.tasks.filter((t) => !t.del);
  const taskById = (id) => db.tasks.find((t) => t.id === id && !t.del);

  /* --- aidat hesapları --- */
  function dueDate(period) {
    const [y, m] = period.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    return new Date(y, m - 1, Math.min(Number(db.settings.dueDay) || 5, last), 23, 59, 59);
  }
  const isOverdue = (period) => clock.today() > dueDate(period);
  function paidSet() {
    const s = new Set();
    db.tx.forEach((t) => { if (!t.del && t.type === 'gelir' && t.category === 'Aidat' && t.flatId && t.period) s.add(t.flatId + '|' + t.period); });
    return s;
  }
  const flatStart = (f) => f.startMonth || db.settings.trackingStart || curYm();
  function flatLate(f, paid) {
    if (f.noDues) return [];
    paid = paid || paidSet();
    return monthsBetween(flatStart(f), curYm()).filter((p) => isOverdue(p) && !paid.has(f.id + '|' + p));
  }
  /* Bu dönemin aidatı hangi sakine ait? null = şu anki sakin, nesne = önceki sakin kaydı */
  function residentForDate(f, dd) {
    const hist = f.history || [];
    if (!hist.length) return null;
    for (let i = 0; i < hist.length; i++) if (hist[i].to && dd < hist[i].to) return hist[i];
    if (f.moveIn && dd < f.moveIn) return hist[hist.length - 1];
    return null;
  }
  function residentFor(f, p) {
    return residentForDate(f, p + '-' + pad(Math.min(Number(db.settings.dueDay) || 5, 28)));
  }
  /* --- katkı payı (işlere bağlı, daire başı eşit) --- */
  const shareTasks = () => db.tasks.filter((t) => !t.del && t.share && t.share.on).sort((a, b) => String(a.share.due || '9999').localeCompare(String(b.share.due || '9999')) || String(a.title).localeCompare(String(b.title), 'tr'));
  const shareFlats = (t) => flats().filter((f) => (!f.noDues || f.manager) && (t.share.exempt || []).indexOf(f.id) < 0);
  const sharePayments = (t, flatId) => db.tx.filter((x) => !x.del && x.type === 'gelir' && x.category === 'Katkı payı' && x.taskId === t.id && x.flatId === flatId);
  const sharePaid = (t, flatId) => sharePayments(t, flatId).reduce((a, x) => a + (Number(x.amount) || 0), 0);
  const shareDate = (t) => { const d = t.status === 'done' && t.doneAt ? t.doneAt : '', v = t.share.due || ''; return d && v ? (d < v ? d : v) : (d || v || isoDate(clock.today())); };
  const shareOwnerPays = (t, f) => !!(t.share && t.share.ownerPays) && f.role === 'Kiracı' && !!f.name;
  const shareOverdue = (t) => !t.share.due || isoDate(clock.today()) > t.share.due;
  function shareState(t, f) {
    const amount = Number(t.share.amount) || 0, paid = sharePaid(t, f.id), rest = Math.max(0, amount - paid);
    const od = shareOverdue(t);
    return { amount, paid, rest, state: rest <= 0 ? 'ok' : paid > 0 ? 'part' : od ? 'due' : 'fut', overdue: od };
  }
  function shareSummary(t) {
    const fl = shareFlats(t); let collected = 0, paidN = 0, debtN = 0, debt = 0;
    fl.forEach((f) => { const st = shareState(t, f); collected += st.paid; if (st.rest <= 0) paidN++; else if (st.overdue) { debtN++; debt += st.rest; } });
    return { n: fl.length, target: fl.length * (Number(t.share.amount) || 0), collected, paidN, debtN, debt };
  }
  function shareDebts(all) {
    const out = [];
    shareTasks().forEach((t) => shareFlats(t).forEach((f) => {
      const st = shareState(t, f);
      if (st.rest > 0 && (st.overdue || (all && residentForDate(f, shareDate(t))))) out.push({ task: t, flat: f, rest: st.rest, amount: st.amount, paid: st.paid, h: residentForDate(f, shareDate(t)) });
    }));
    return out;
  }
  /* geçmiş aylar: şimdiki sakin / önceki kişiler */
  function lateSplit(f, paid) {
    const late = flatLate(f, paid), cur = [], prev = {};
    late.forEach((p) => { const r = residentFor(f, p); if (r) { const i = f.history.indexOf(r); (prev[i] = prev[i] || { h: r, late: [] }).late.push(p); } else cur.push(p); });
    return { cur, prev: Object.keys(prev).map((k) => prev[k]) };
  }
  const managerFlat = () => flats().find((f) => f.manager) || null;
  function debtors() {
    const paid = paidSet();
    const dues = Number(db.settings.monthlyDues) || 0;
    return flats().map((f) => { const late = flatLate(f, paid); return { flat: f, late, amount: late.length * dues }; }).filter((d) => d.late.length);
  }
  function monthSummary(p) {
    let gelir = 0, gider = 0;
    db.tx.forEach((t) => {
      if (t.del || !String(t.date).startsWith(p)) return;
      if (t.type === 'gelir') gelir += Number(t.amount) || 0; else gider += Number(t.amount) || 0;
    });
    const paid = paidSet();
    let expected = 0, paidCount = 0;
    flats().forEach((f) => {
      if (f.noDues || flatStart(f) > p) return;
      expected++;
      if (paid.has(f.id + '|' + p)) paidCount++;
    });
    return { gelir, gider, net: gelir - gider, expected, paid: paidCount };
  }
  function balance() {
    let b = Number(db.settings.openingBalance) || 0;
    db.tx.forEach((t) => { if (!t.del) b += (t.type === 'gelir' ? 1 : -1) * (Number(t.amount) || 0); });
    return b;
  }
  function lastMonths(n) {
    const end = curYm();
    return monthsBetween(addMonths(end, -(n - 1)), end).map((p) => Object.assign({ period: p }, monthSummary(p)));
  }
  function yearMonths(y) { return Array.from({ length: 12 }, (_, i) => y + '-' + pad(i + 1)); }
  function categoryTotals(from, to, type) {
    const m = {};
    db.tx.forEach((t) => {
      if (t.del || t.type !== type || t.date < from || t.date > to) return;
      m[t.category] = (m[t.category] || 0) + (Number(t.amount) || 0);
    });
    return Object.keys(m).map((k) => ({ name: k, amount: m[k] })).sort((a, b) => b.amount - a.amount);
  }

  /* --- mesaj --- */
  function periodsLabel(late) {
    if (!late.length) return '';
    const cy = String(clock.today().getFullYear());
    const names = late.map((p) => (p.slice(0, 4) === cy ? monthName(p) : monthName(p) + ' ' + p.slice(0, 4)));
    if (names.length === 1) return names[0];
    return names.slice(0, -1).join(', ') + ' ve ' + names[names.length - 1];
  }
  /* Sakin yoksa (daire boşsa) iletişim ev sahibine yönlenir */
  function contactOf(flat) {
    if (flat.name) return { name: flat.name, phone: flat.phone || '', owner: false };
    return { name: flat.ownerName || '', phone: flat.ownerPhone || '', owner: true };
  }
  function fillTemplate(tpl, flat, late, nameOv) {
    const dues = Number(db.settings.monthlyDues) || 0;
    const map = {
      '{sakin}': (nameOv !== undefined ? nameOv : contactOf(flat).name) || 'komşumuz', '{daire}': flat.no, '{apartman}': db.settings.apartmentName || 'Apartman',
      '{dönem}': periodsLabel(late), '{tutar}': money(late.length * dues),
    };
    return String(tpl).replace(/\{(sakin|daire|apartman|dönem|tutar)\}/g, (m) => map[m]);
  }
  function normalizePhone(p) {
    let d = String(p || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('0')) d = '90' + d.slice(1);
    else if (d.length === 10) d = '90' + d;
    return d;
  }
  function waUrl(phone, text) {
    const n = normalizePhone(phone);
    return n ? 'https://wa.me/' + n + '?text=' + encodeURIComponent(text) : '';
  }
  const sentKey = (late) => late.join(',');
  function sentFor(flatId, key) {
    return db.sent.filter((s) => !s.del && s.flatId === flatId && s.key === key).sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;
  }
  function logSent(flatId, key) {
    db.sent.push({ id: uid(), flatId, key, date: isoDate(clock.today()), u: nowMs() });
    commit();
  }

  /* --- devir --- */
  function exportData() {
    return JSON.stringify({ app: 'apartman-yonetimi', version: 1, exportedAt: new Date().toISOString(), data: serialize() });
  }
  function importData(text) {
    let o;
    try { o = JSON.parse(text); } catch (e) { return { ok: false, error: 'Dosya okunamadı (geçerli bir devir dosyası değil).' }; }
    if (!o || o.app !== 'apartman-yonetimi' || !o.data || !Array.isArray(o.data.flats)) return { ok: false, error: 'Bu dosya bir Apartman Yönetimi devir dosyası değil.' };
    backupLocal('before_import');
    replaceData(o.data, { dirty: true });
    db.meta.forceOverwrite = true;
    persist();
    return { ok: true };
  }

  /* başka sekmede/pencerede yapılan değişikliği al (eski kopya üzerine yazmasın) */
  if (global.addEventListener) {
    global.addEventListener('storage', (e) => {
      if (e.key !== KEY) return;
      db = load();
      notify();
    });
  }

  /* gelir-gider kayıtlarını toptan değiştir; daire ve sakin bilgilerine dokunma */
  function importKasa(text) {
    let o;
    try { o = JSON.parse(text); } catch (e) { return { ok: false, error: 'Dosya okunamadı.' }; }
    if (!o || o.app !== 'apartman-yonetimi' || o.kind !== 'kasa' || !Array.isArray(o.tx)) return { ok: false, error: 'Bu dosya bir gelir-gider kayıt dosyası değil.' };
    const byNo = {};
    flats().forEach((f) => { byNo[String(f.no)] = f.id; });
    const missing = Array.from(new Set(o.tx.filter((x) => x.flatNo && !byNo[String(x.flatNo)]).map((x) => x.flatNo)));
    if (missing.length) return { ok: false, error: 'Bu daire numaraları uygulamada yok: ' + missing.join(', ') + '. Önce Daireler bölümüne ekleyin.' };
    backupLocal('before_kasa');
    let removed = 0;
    db.tx.forEach((x) => { if (!x.del) { x.del = true; x.u = stamp(x.u); removed++; } });
    o.tx.forEach((x) => {
      db.tx.push({
        id: uid(), type: x.type, category: x.category, amount: Number(x.amount) || 0, date: x.date,
        description: x.description || '', flatId: x.flatNo ? byNo[String(x.flatNo)] : '', period: x.period || '', u: nowMs(),
      });
    });
    if (typeof o.openingBalance === 'number' && o.openingBalance !== Number(db.settings.openingBalance)) {
      db.settings.openingBalance = o.openingBalance; db.settings.u = stamp(db.settings.u);
    }
    commit();
    return { ok: true, removed, added: o.tx.length };
  }

  APT.store = {
    importKasa,
    revision, clock, uid, pad, ymOf, isoDate, curYm, addMonths, monthsBetween, monthName, monthShort, monthLabel, MONTHS, MONTHS_SHORT,
    money, parseAmount, DEFAULT_TEMPLATE,
    get, meta, setMeta, markSynced, onChange, serialize, merge, replaceData, backupLocal, normalize,
    residentFor, residentForDate, shareTasks, shareDate, shareFlats, sharePayments, sharePaid, shareState, shareOwnerPays, shareSummary, shareDebts, updateSettings, setup, addFlat, updateFlat, removeFlat, flats, flatById,
    addTx, updateTx, removeTx, txs, addTask, updateTask, removeTask, tasks, taskById, addUser, updateUser, removeUser, users, userById, addLog, logs,
    dueDate, isOverdue, paidSet, flatStart, flatLate, lateSplit, managerFlat, debtors, monthSummary, balance, lastMonths, yearMonths, categoryTotals,
    periodsLabel, contactOf, fillTemplate, normalizePhone, waUrl, sentKey, sentFor, logSent,
    exportData, importData,
  };
})(typeof window !== 'undefined' ? window : globalThis);
