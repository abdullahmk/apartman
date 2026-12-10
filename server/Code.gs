/* Apartman Yönetimi · sunucu betiği (Google Apps Script)
   Sakin girişi, şifre değiştirme, ödeme bildirimi, talepler ve duyuru için küçük bir sunucudur.
   Veriler, bu betiği yayınlayan Google hesabının Drive'ında "apartman-sunucu.json" dosyasında durur.
   Uygulama, aşağıdaki ADMIN_KEY değerini otomatik doldurur; elle değiştirmeyin. */

var ADMIN_KEY = '__ADMIN_KEY__';
var SERVER_VERSION = 6;
var FILE_NAME = 'apartman-sunucu.json';
var MAX_FAIL = 5;          // art arda yanlış şifre sayısı
var LOCK_MIN = 15;         // kilit süresi (dakika)
var TOKEN_DAYS = 30;       // oturum süresi
var TOPICS = ['Arıza', 'Temizlik', 'Güvenlik', 'Diğer'];

function doGet() {
  return ContentService.createTextOutput('Apartman sunucusu çalışıyor.');
}

function doPost(e) {
  var out;
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out = handle(body);
  } catch (err) {
    out = { ok: false, error: 'server', msg: String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- depolama ---------- */
var BACKUP_NAME = 'apartman-sunucu-yedek.json';
function loadState() {
  var it = DriveApp.getFilesByName(FILE_NAME), f = null, best = -1;
  while (it.hasNext()) {            // aynı adda birden fazla dosya varsa en son güncellenen kullanılır
    var c = it.next(), t = c.getLastUpdated ? c.getLastUpdated().getTime() : 0;
    if (!f || t > best) { f = c; best = t; }
  }
  if (f) {
    var raw = f.getBlob().getDataAsString();
    // Boş ya da bozuk dosya "boş veri" sayılıp üzerine yazılmaz; işlem hata verir, veri korunur.
    if (!raw || !raw.trim()) throw new Error('Veri dosyası okunamadı (boş döndü).');
    var st = fillState(JSON.parse(raw));
    st.__raw = raw;
    return st;
  }
  var st0 = fillState({});
  DriveApp.createFile(FILE_NAME, JSON.stringify(st0), 'text/plain');
  return st0;
}
function backupState(raw) {
  if (!raw) return;
  var it = DriveApp.getFilesByName(BACKUP_NAME);
  if (it.hasNext()) {
    var bf = it.next(), t = bf.getLastUpdated ? bf.getLastUpdated().getTime() : 0;
    if (Date.now() - t > 10 * 60000) bf.setContent(raw);      // en çok 10 dakikada bir yedek
  } else DriveApp.createFile(BACKUP_NAME, raw, 'text/plain');
}
function saveState(st) {
  var raw = st.__raw; delete st.__raw;
  var s = JSON.stringify(st);
  if (raw !== undefined && raw === s) return;                 // değişmediyse yazma (okuma işlemleri dosyaya dokunmaz)
  backupState(raw);
  var it = DriveApp.getFilesByName(FILE_NAME), f = null, best = -1;
  while (it.hasNext()) { var c = it.next(), t = c.getLastUpdated ? c.getLastUpdated().getTime() : 0; if (!f || t > best) { f = c; best = t; } }
  if (f) f.setContent(s); else DriveApp.createFile(FILE_NAME, s, 'text/plain');
}
function fillState(st) {
  st.users = st.users || {};
  st.blocks = st.blocks || {};
  st.claims = st.claims || [];
  st.reqs = st.reqs || [];
  st.log = st.log || [];
  st.announce = st.announce || null;
  st.announces = st.announces || [];
  st.appUrl = st.appUrl || '';
  st.secret = st.secret || (Utilities.getUuid() + Utilities.getUuid());
  return st;
}
function withState(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var st = loadState();
    var r = fn(st);
    saveState(st);
    return r;
  } finally {
    lock.releaseLock();
  }
}

/* ---------- yardımcılar ---------- */
function norm(u) { return String(u == null ? '' : u).trim().toLowerCase(); }
function hex(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += ('0' + (bytes[i] & 255).toString(16)).slice(-2); return s; }
function sha(s) { return hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)); }
function hmac(s, key) { return hex(Utilities.computeHmacSha256Signature(s, key)); }
function nowIso() { return new Date().toISOString(); }
function logAdd(st, text) { st.log.push({ t: nowIso(), text: text }); if (st.log.length > 200) st.log = st.log.slice(-200); }
function newId() { return Utilities.getUuid().replace(/-/g, '').slice(0, 10); }
function clip(s, n) { return String(s == null ? '' : s).slice(0, n); }

function makeToken(st, name, u) {
  var exp = Date.now() + TOKEN_DAYS * 86400000;
  return name + '|' + exp + '|' + hmac(name + '|' + exp + '|' + String(u.h).slice(0, 16), st.secret);
}
function whoIs(st, token) {
  var t = String(token || '');
  var i2 = t.lastIndexOf('|'); if (i2 < 0) return null;
  var i1 = t.lastIndexOf('|', i2 - 1); if (i1 < 0) return null;
  var name = t.slice(0, i1), exp = Number(t.slice(i1 + 1, i2)), sig = t.slice(i2 + 1);
  var u = st.users[name];
  if (!u || !u.h || !(exp > Date.now())) return null;
  if (hmac(name + '|' + exp + '|' + String(u.h).slice(0, 16), st.secret) !== sig) return null;
  return name;
}
function notify(st, subject, body) {
  try {
    var to = Session.getEffectiveUser().getEmail();
    if (to) MailApp.sendEmail(to, subject, body + (st.appUrl ? '\n\nUygulamayı aç: ' + st.appUrl + '#/bekleyenler' : ''));
  } catch (e) { /* e-posta gönderilemese de işlem sürer */ }
}
function flatLabel(st, name, fid) {
  var u = st.users[name] || {}, f = u.flat || {}, fl = u.flats || [], i, nos = [];
  if (fid) for (i = 0; i < fl.length; i++) if (fl[i].id === fid) return 'Daire ' + fl[i].no + (fl[i].name ? ' · ' + fl[i].name : '');
  if (fl.length > 1) { for (i = 0; i < fl.length; i++) nos.push(fl[i].no); return 'Daire ' + nos.join(' + '); }
  return 'Daire ' + (f.no || '?') + (f.name ? ' · ' + f.name : '');
}

/* ---------- yönlendirme ---------- */
function handle(b) {
  var a = String(b.action || '');
  if (a.indexOf('a_') === 0) {
    if (!b.key || ADMIN_KEY.slice(0, 7) === '__ADMIN' || b.key !== ADMIN_KEY) return { ok: false, error: 'auth' };
    return withState(function (st) { return admin(a, b, st); });
  }
  return withState(function (st) { return resident(a, b, st); });
}

/* ---------- yönetici işlemleri ---------- */
function admin(a, b, st) {
  var i, k;
  if (a === 'a_push') {
    var seen = {};
    var us = b.users || [];
    for (i = 0; i < us.length; i++) {
      var n = norm(us[i].username); if (!n) continue;
      seen[n] = 1;
      var r = st.users[n];
      if (!r) r = st.users[n] = { created: Date.now(), fail: 0, lock: 0, lastLogin: 0, pwChanged: 0 };
      r.flat = { no: clip(us[i].flat && us[i].flat.no, 20), name: clip(us[i].flat && us[i].flat.name, 80) };
      r.off = !!us[i].off;
      var fls = us[i].flats instanceof Array ? us[i].flats : [];
      r.flats = [];
      for (var fi = 0; fi < fls.length && fi < 12; fi++) if (fls[fi] && fls[fi].id) r.flats.push({ id: clip(fls[fi].id, 40), no: clip(fls[fi].no, 20), name: clip(fls[fi].name, 80) });
      if (r.off) delete st.blocks[n];
      if (us[i].pv) {
        r.salt = newId() + newId();
        r.h = sha(r.salt + String(us[i].pv));
        r.fail = 0; r.lock = 0; r.pwChanged = 0;
        logAdd(st, 'Şifre yönetici tarafından belirlendi: @' + n);
      }
    }
    for (k in st.users) if (st.users.hasOwnProperty(k) && !seen[k]) { delete st.users[k]; delete st.blocks[k]; }
    var bl = b.blocks || {};
    for (k in bl) if (bl.hasOwnProperty(k) && seen[k] && !st.users[k].off) st.blocks[k] = bl[k];
    if (b.hasOwnProperty('announces') && b.announces instanceof Array) {
      var an = [];
      for (var ai = 0; ai < b.announces.length && an.length < 5; ai++) {
        var a = b.announces[ai];
        if (a && a.text) an.push({ id: clip(a.id, 40), text: clip(a.text, 600), at: clip(a.at, 40), until: clip(a.until, 10) });
      }
      st.announces = an;
      st.announce = null;
    }
    if (b.appUrl) st.appUrl = clip(b.appUrl, 300);
    if (b.apt) st.apt = clip(b.apt, 80);
    return { ok: true, ver: SERVER_VERSION };
  }
  if (a === 'a_list') {
    var um = {};
    for (k in st.users) if (st.users.hasOwnProperty(k)) um[k] = { off: !!st.users[k].off, hasPw: !!st.users[k].h, lastLogin: st.users[k].lastLogin || 0, pwChanged: st.users[k].pwChanged || 0 };
    return { ok: true, ver: SERVER_VERSION, now: Date.now(), claims: st.claims.slice(-200), reqs: st.reqs.slice(-200), users: um, log: st.log.slice(-60) };
  }
  if (a === 'a_claim') {
    for (i = 0; i < st.claims.length; i++) if (st.claims[i].id === b.id) {
      var c = st.claims[i];
      if (b.status !== 'onay' && b.status !== 'red') return { ok: false, error: 'bad' };
      if (c.status === 'bekliyor') {
        c.status = b.status; c.reason = clip(b.reason, 300); c.decidedAt = Date.now();
        logAdd(st, (b.status === 'onay' ? 'Ödeme onaylandı: ' : 'Ödeme reddedildi: ') + flatLabel(st, c.user) + ' · ' + c.label);
      }
      return { ok: true };
    }
    return { ok: false, error: 'notfound' };
  }
  if (a === 'a_req') {
    for (i = 0; i < st.reqs.length; i++) if (st.reqs[i].id === b.id) {
      var q = st.reqs[i];
      var okS = { alindi: 1, islemde: 1, cozuldu: 1, red: 1 };
      if (b.status && !okS[b.status]) return { ok: false, error: 'bad' };
      var was = q.status;
      if (b.status) q.status = b.status;
      if (b.hasOwnProperty('note')) q.note = clip(b.note, 300);
      if (b.hasOwnProperty('taskId')) q.taskId = clip(b.taskId, 40);
      q.upd = Date.now();
      if (was !== q.status) logAdd(st, 'Talep ' + q.status + ': ' + flatLabel(st, q.user) + ' · ' + q.title);
      return { ok: true };
    }
    return { ok: false, error: 'notfound' };
  }
  return { ok: false, error: 'unknown' };
}

/* ---------- sakin işlemleri ---------- */
function liveAnnounces(st) {
  var today = Utilities.formatDate(new Date(), 'Europe/Istanbul', 'yyyy-MM-dd'), out = [];
  var l = st.announces || [];
  if (!l.length && st.announce && st.announce.text) l = [st.announce];
  for (var i = 0; i < l.length; i++) if (!l[i].until || String(l[i].until) >= today) out.push(l[i]);
  return out;
}

function payload(st, name, token) {
  var own = function (l) { var o = []; for (var i = l.length - 1; i >= 0 && o.length < 60; i--) if (l[i].user === name) o.push(l[i]); return o; };
  var out = { ok: true, user: name, block: st.blocks[name] || null, announces: liveAnnounces(st), claims: own(st.claims), reqs: own(st.reqs), now: Date.now() };
  if (token) out.token = token;
  return out;
}
function canSend(st, name) {
  var b = st.blocks[name];
  return !!(b && b.perms && b.perms.bildir);
}

function resident(a, b, st) {
  var n, u, i;
  if (a === 'info') return { ok: true, apt: st.apt || '' };
  if (a === 'login') {
    n = norm(b.u); u = st.users[n];
    if (!u || !u.h) return { ok: false, error: 'bad' };
    if (u.off) { if (sha(u.salt + String(b.v || '')) === u.h) return { ok: false, error: 'off' }; return { ok: false, error: 'bad' }; }
    if ((u.lock || 0) > Date.now()) return { ok: false, error: 'locked', until: u.lock };
    if (sha(u.salt + String(b.v || '')) !== u.h) {
      u.fail = (u.fail || 0) + 1;
      if (u.fail >= MAX_FAIL) { u.lock = Date.now() + LOCK_MIN * 60000; u.fail = 0; logAdd(st, 'Çok sayıda hatalı giriş, hesap kilitlendi: @' + n); }
      return { ok: false, error: 'bad' };
    }
    u.fail = 0; u.lock = 0; u.lastLogin = Date.now();
    logAdd(st, 'Giriş: ' + flatLabel(st, n) + ' (@' + n + ')');
    return payload(st, n, makeToken(st, n, u));
  }
  n = whoIs(st, b.token);
  if (!n) return { ok: false, error: 'session' };
  u = st.users[n];
  if (u.off) return { ok: false, error: 'off' };
  if (a === 'data') return payload(st, n);
  if (a === 'chpw') {
    var nv = String(b.nv || '');
    if (sha(u.salt + String(b.v || '')) !== u.h) return { ok: false, error: 'bad' };
    if (nv.length < 20) return { ok: false, error: 'weak' };
    u.salt = newId() + newId(); u.h = sha(u.salt + nv); u.pwChanged = Date.now();
    logAdd(st, 'Şifre değiştirildi: ' + flatLabel(st, n) + ' (@' + n + ')');
    return payload(st, n, makeToken(st, n, u));
  }
  if (a === 'claim') {
    if (!canSend(st, n)) return { ok: false, error: 'perm' };
    var blk = st.blocks[n], kind = b.kind === 'katki' ? 'katki' : 'aidat', ref = String(b.ref || ''), label = '', max = 0, fid = '', fno = '', unit = blk;
    if (blk.units && blk.units.length) {
      var want = String(b.fid || blk.units[0].fid);
      unit = null;
      for (i = 0; i < blk.units.length; i++) if (blk.units[i].fid === want) unit = blk.units[i];
      if (!unit) return { ok: false, error: 'nodebt' };
      fid = unit.fid; fno = unit.flat ? String(unit.flat.no) : '';
    }
    if (unit.ow && kind === 'aidat') return { ok: false, error: 'nodebt' };
    if (kind === 'aidat' && unit.aidat && unit.aidat.rows) {
      for (i = 0; i < unit.aidat.rows.length; i++) if (unit.aidat.rows[i].p === ref && unit.aidat.rows[i].state === 'due') { label = 'Aidat · ' + unit.aidat.rows[i].label; max = Number(unit.aidat.rows[i].amount); }
    } else if (kind === 'katki' && unit.katki) {
      for (i = 0; i < unit.katki.length; i++) if (unit.katki[i].id === ref && unit.katki[i].rest > 0 && (unit.ow ? !!unit.katki[i].o : !unit.katki[i].o)) { label = 'Katkı payı · ' + unit.katki[i].title; max = Number(unit.katki[i].rest); }
    }
    if (!label) return { ok: false, error: 'nodebt' };
    var amount = Math.round(Number(b.amount) * 100) / 100;
    if (!(amount > 0) || amount > max + 0.001) return { ok: false, error: 'amount', max: max };
    for (i = 0; i < st.claims.length; i++) if (st.claims[i].user === n && st.claims[i].kind === kind && st.claims[i].ref === ref && (st.claims[i].fid || '') === fid && st.claims[i].status === 'bekliyor') return { ok: false, error: 'dup' };
    var c = { id: newId(), user: n, fid: fid, fno: fno, kind: kind, ref: ref, label: label, amount: amount, note: clip(b.note, 300), at: Date.now(), status: 'bekliyor', reason: '' };
    st.claims.push(c);
    if (st.claims.length > 600) st.claims = st.claims.slice(-600);
    logAdd(st, 'Ödeme bildirimi: ' + flatLabel(st, n, fid) + ' · ' + label + ' · ' + amount);
    notify(st, flatLabel(st, n, fid) + ' · ' + label + ' · ödeme bildirimi',
      flatLabel(st, n, fid) + ' ödeme bildirdi.\n\nKonu: ' + label + '\nTutar: ' + amount + ' TL' + (c.note ? '\nNot: ' + c.note : ''));
    return payload(st, n);
  }
  if (a === 'req') {
    if (!canSend(st, n)) return { ok: false, error: 'perm' };
    var topic = TOPICS.indexOf(b.topic) >= 0 ? b.topic : 'Diğer', title = clip(b.title, 100).trim(), text = clip(b.text, 1000).trim();
    if (title.length < 3) return { ok: false, error: 'title' };
    var open = 0;
    for (i = 0; i < st.reqs.length; i++) if (st.reqs[i].user === n && (st.reqs[i].status === 'alindi' || st.reqs[i].status === 'islemde')) open++;
    if (open >= 3) return { ok: false, error: 'limit' };
    var rfid = '', rfno = '', ru = st.users[n] || {}, rl = ru.flats || [];
    for (i = 0; i < rl.length; i++) if (rl[i].id === String(b.fid || '')) { rfid = rl[i].id; rfno = String(rl[i].no); }
    var q = { id: newId(), user: n, fid: rfid, fno: rfno, topic: topic, title: title, text: text, at: Date.now(), status: 'alindi', note: '', taskId: '' };
    st.reqs.push(q);
    if (st.reqs.length > 600) st.reqs = st.reqs.slice(-600);
    logAdd(st, 'Talep: ' + flatLabel(st, n, rfid) + ' · ' + topic + ' · ' + title);
    notify(st, flatLabel(st, n, rfid) + ' · ' + topic + ': ' + title, flatLabel(st, n, rfid) + ' yeni talep gönderdi.\n\nKonu: ' + topic + '\nBaşlık: ' + title + (text ? '\n\n' + text : ''));
    return payload(st, n);
  }
  return { ok: false, error: 'unknown' };
}
