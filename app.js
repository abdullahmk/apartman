/* Arayüz: görünümler, olaylar, yönlendirme */
(function () {
  'use strict';
  const S = APT.store, D = APT.drive;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = S.money;
  const who = (f) => S.contactOf(f).name;
  const residentMode = !!(APT.sakin && APT.sakin.isResidentRoute());
  const whoPhone = (f) => S.contactOf(f).phone;
  const fmtDate = (iso) => (iso ? String(iso).split('-').reverse().join('.') : '');
  const shortDate = (iso) => { if (!iso) return ''; const p = iso.split('-'); return Number(p[2]) + ' ' + S.MONTHS_SHORT[Number(p[1]) - 1]; };

  const ICON = {
    ozet: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
    daireler: 'M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM21 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
    kasa: 'M7 7h13l-3-3M17 17H4l3 3',
    isler: 'M9 6h11M9 12h11M9 18h11M3.5 6l1.2 1.2L7 5M3.5 12l1.2 1.2L7 11M3.5 18l1.2 1.2L7 17',
    aidat: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
    mesaj: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
    raporlar: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    ayarlar: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    notlar: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
  };
  ICON.bekleyenler = ICON.mesaj;
  const svg = (d, s) => '<svg width="' + (s || 20) + '" height="' + (s || 20) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
  const NAV = [['ozet', 'Genel'], ['daireler', 'Daireler'], ['aidat', 'Aidat / Borç'], ['kasa', 'Gelir – Gider'], ['isler', 'İşler'], ['notlar', 'Bina notları'], ['raporlar', 'Raporlar'], ['ayarlar', 'Ayarlar']];
  const navItems = () => { const l = NAV.slice(); if (srvCfg().on) l.splice(5, 0, ['bekleyenler', 'Bekleyenler']); return l; };
  const BOTTOM = [['ozet', 'Genel'], ['daireler', 'Daireler'], ['aidat', 'Aidat'], ['kasa', 'Kasa']];

  const GELIR_CATS = ['Aidat', 'Diğer'];
  const GIDER_CATS = ['Temizlik', 'Asansör', 'Elektrik', 'Bakım – Onarım', 'EFT', 'Demirbaş', 'Sarf malzeme', 'Diğer'];

  const ui = {
    flatFilter: 'all', flatSearch: '', taskFilter: 'open', taskSearch: '',
    kasaMode: 'month', kasaMonth: null, kasaYear: null, kasaMonths: [], kasaFrom: '', kasaTo: '', kasaType: 'all', kasaCat: 'all', kasaFlat: 'all', kasaSearch: '',
    aidatYear: null, report: 'aylik', repMonth: null, repYear: null, repFlat: null,
  };
  let currentCsv = null;
  let pendingRemote = null;
  let deferredInstall = null;

  /* ---------- yardımcılar ---------- */
  function toast(msg, act) {
    const t = $('#toast');
    t.textContent = msg;
    if (act) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'toast-act'; b.dataset.act = act[1]; b.textContent = act[0];
      t.appendChild(b);
    }
    t.classList.toggle('has-act', !!act);
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), act ? 8000 : 3600);
  }
  /* daire değişikliklerini geri alma (son 20 değişiklik, bu cihazda saklanır) */
  const UNDO_KEY = 'apt_undo_flats';
  const undoList = () => { try { return JSON.parse(localStorage.getItem(UNDO_KEY) || '[]'); } catch (e) { return []; } };
  const undoSave = (l) => { try { localStorage.setItem(UNDO_KEY, JSON.stringify(l.slice(-60))); } catch (e) { /* yoksay */ } };
  function undoPush(id, label) {
    const f = id ? S.flatById(id) : null;
    const l = undoList();
    l.push({ id: id || '', label, before: f ? JSON.parse(JSON.stringify(f)) : null });
    undoSave(l);
  }
  function undoNewId(id) { const l = undoList(); if (l.length && !l[l.length - 1].id) { l[l.length - 1].id = id; undoSave(l); } }
  function undoFlat(flatId) {
    const l = undoList();
    let k = l.length - 1;
    if (flatId) { k = -1; for (let n = l.length - 1; n >= 0; n--) if (l[n].id === flatId) { k = n; break; } }
    const e = k >= 0 ? l.splice(k, 1)[0] : null;
    if (!e) return toast('Geri alınacak değişiklik yok.');
    const cur = S.flatById(e.id);
    if (!cur) return toast('Bu daire bulunamadı.');
    if (!e.before) S.updateFlat(e.id, { del: true });
    else {
      const p = Object.assign({}, e.before);
      Object.keys(cur).forEach((k2) => { if (!(k2 in e.before) && k2 !== 'id' && k2 !== 'u') p[k2] = undefined; });
      S.updateFlat(e.id, p);
    }
    undoSave(l);
    closeModal(); render(); toast('Geri alındı: ' + e.label);
    if (flatId && S.flatById(flatId) && !S.flatById(flatId).del) openModal(flatForm(S.flatById(flatId)));
  }
  function opts(list, sel) { return list.map((o) => '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(sel) ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join(''); }
  function head(title, sub, actions) {
    return '<header class="page-head"><div><h1>' + esc(title) + '</h1>' + (sub ? '<p class="sub">' + sub + '</p>' : '') + '</div>' + (actions ? '<div class="head-actions no-print">' + actions + '</div>' : '') + '</header>';
  }
  /* Raporu doğrudan tuvale çizer (foreignObject kullanmaz: iPhone/Safari ve Edge'de de çalışır) */
  function paintPaper(src, w, h, k) {
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext('2d');
    g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, c.width, c.height);
    g.scale(k, k);
    const o = src.getBoundingClientRect(), clear = (v) => !v || v === 'transparent' || /^rgba\(.*,\s*0\)$/.test(v);
    const rr = (x, y, ww, hh, r) => { g.beginPath(); if (r > 0 && g.roundRect) g.roundRect(x, y, ww, hh, Math.min(r, ww / 2, hh / 2)); else g.rect(x, y, ww, hh); };
    const text = (node, cs) => {
      const t = node.nodeValue; if (!t || !t.trim()) return;
      const rg = document.createRange(), lines = [];
      for (let i = 0; i < t.length; i++) {
        rg.setStart(node, i); rg.setEnd(node, i + 1);
        const rs = rg.getClientRects(); if (!rs.length) continue;
        const r = rs[0]; if (r.width === 0 && t[i] !== ' ') continue;
        let ln = lines[lines.length - 1];
        if (!ln || Math.abs(r.top - ln.top) > 3) { ln = { top: r.top, h: r.height, x: r.left, s: '' }; lines.push(ln); }
        ln.s += t[i];
      }
      g.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
      g.fillStyle = cs.color; g.textBaseline = 'middle'; g.textAlign = 'left';
      if ('letterSpacing' in g) g.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
      const up = cs.textTransform === 'uppercase';
      lines.forEach((ln) => { const str = ln.s.replace(/\s+$/, ''); if (str) g.fillText(up ? str.toLocaleUpperCase('tr') : str, ln.x - o.left, ln.top - o.top + ln.h / 2 + 0.5); });
    };
    const walk = (el) => {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      const r = el.getBoundingClientRect(), x = r.left - o.left, y = r.top - o.top;
      if (r.width > 0 && r.height > 0) {
        if (!clear(cs.backgroundColor)) { g.fillStyle = cs.backgroundColor; rr(x, y, r.width, r.height, parseFloat(cs.borderTopLeftRadius) || 0); g.fill(); }
        [['Top', x, y, r.width, 0], ['Bottom', x, y + r.height, r.width, 1], ['Left', x, y, 0, r.height], ['Right', x + r.width, y, 1, r.height]].forEach((sd) => {
          const bw = parseFloat(cs['border' + sd[0] + 'Width']) || 0;
          if (!bw || cs['border' + sd[0] + 'Style'] === 'none' || clear(cs['border' + sd[0] + 'Color'])) return;
          g.fillStyle = cs['border' + sd[0] + 'Color'];
          if (sd[0] === 'Top') g.fillRect(x, y, r.width, bw);
          else if (sd[0] === 'Bottom') g.fillRect(x, y + r.height - bw, r.width, bw);
          else if (sd[0] === 'Left') g.fillRect(x, y, bw, r.height);
          else g.fillRect(x + r.width - bw, y, bw, r.height);
        });
      }
      for (let n = el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 1) walk(n); else if (n.nodeType === 3) text(n, cs);
      }
    };
    walk(src);
    return c;
  }
  function saveReportImage() {
    const src = document.querySelector('.paper');
    if (!src || !currentCsv) return toast('Kaydedilecek rapor yok.');
    const w = Math.ceil(src.getBoundingClientRect().width), h = Math.ceil(src.scrollHeight);
    let k = 2;
    while (k > 1 && (w * k > 8000 || h * k > 12000 || w * h * k * k > 60e6)) k -= 0.5;
    let c;
    src.classList.add('paper-light');
    try { c = paintPaper(src, w, h, k); } catch (e) { c = null; } finally { src.classList.remove('paper-light'); }
    if (!c) return toast('Resim oluşturulamadı. Bunun yerine PDF olarak kaydedin.');
    try {
      c.toBlob((blob) => {
        if (!blob) return toast('Resim oluşturulamadı. Bunun yerine PDF olarak kaydedin.');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = currentCsv.file + '.png';
        document.body.appendChild(a); a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
        toast('Resim kaydedildi.');
      }, 'image/png');
    } catch (e) { toast('Resim oluşturulamadı. Bunun yerine PDF olarak kaydedin.'); }
  }
  function downloadFile(name, content, mime) {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function csvText(rows) {
    const cell = (v) => { const s = String(v == null ? '' : v); return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
  }
  const numCsv = (n) => String(Math.round((Number(n) || 0) * 100) / 100).replace('.', ',');
  const yearsList = () => {
    const cy = S.clock.today().getFullYear();
    const st = S.get().settings.trackingStart;
    const from = Math.min(cy, st ? Number(st.slice(0, 4)) : cy);
    const out = [];
    for (let y = cy; y >= from; y--) out.push(y);
    return out;
  };

  /* ---------- tema ---------- */
  function applyTheme(v) {
    document.documentElement.dataset.theme = v;
    const dark = v === 'dark' || (v === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    const m = $('meta[name="theme-color"]');
    if (m) m.setAttribute('content', dark ? '#0E1626' : '#13203A');
  }
  const getTheme = () => { try { return localStorage.getItem('apt_theme') || 'light'; } catch (e) { return 'light'; } };
  function setTheme(v) { try { localStorage.setItem('apt_theme', v); } catch (e) { /* önemsiz */ } applyTheme(v); }

  /* ---------- kabuk (menü, durum çipi) ---------- */
  function route() {
    const h = (location.hash || '#/ozet').replace(/^#\/?/, '').split('?')[0];
    return VIEWS[h] ? h : 'ozet';
  }
  function syncInfo() {
    const di = D.state(), dirty = S.meta().dirty;
    if (!di.configured) return { t: 'Yalnızca bu cihazda', cls: 'off' };
    if (!di.email) return { t: 'Drive bağlı değil', cls: 'off' };
    if (di.busy) return { t: 'Eşitleniyor…', cls: 'warn' };
    if (!di.tokenValid) return { t: (dirty ? 'Eşitlenmedi' : 'Eşitle') + ' · dokunun', cls: 'warn' };
    if (dirty) return { t: 'Eşitleniyor…', cls: 'warn' };
    const ls = S.meta().lastSync;
    const d = ls ? new Date(ls) : null;
    return { t: 'Eşitlendi' + (d ? ' ' + S.pad(d.getHours()) + ':' + S.pad(d.getMinutes()) : ''), cls: 'ok' };
  }
  function renderChrome() {
    const r = route();
    const name = S.get().settings.apartmentName || 'Apartman Yönetimi';
    const si = syncInfo();
    const chip = '<button class="sync-chip ' + si.cls + '" data-act="sync-chip"><span class="dot"></span>' + esc(si.t) + '</button>';
    $('#sidebar').innerHTML =
      '<div class="brand"><div class="logo">' + svg('M4 21V5l8-2v18M12 9h8v12M8 8h.01M8 12h.01M8 16h.01', 20) + '</div><div><div class="b1">Apartman Yönetimi</div><div class="b2">' + esc(name) + '</div></div></div>' +
      '<nav aria-label="Ana menü">' + navItems().map((n) => '<a class="nav-item' + (n[0] === r ? ' active' : '') + '" href="#/' + n[0] + '"' + (n[0] === r ? ' aria-current="page"' : '') + '>' + svg(ICON[n[0]], 18) + '<span>' + n[1] + '</span>' + (n[0] === 'bekleyenler' && pendingCount() ? '<b class="nbadge">' + pendingCount() + '</b>' : '') + '</a>').join('') + '</nav>' +
      '<div class="side-foot"><button type="button" class="sync-chip sr-btn" data-act="search-open" aria-label="Ara">' + svg('M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-4.3-4.3', 16) + 'Ara <small>Ctrl K</small></button>' + chip + '</div>';
    $('#topbar').innerHTML = '<div class="tb-name">' + esc(name) + '</div><button type="button" class="tb-sr" data-act="search-open" aria-label="Ara">' + svg('M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-4.3-4.3', 20) + '</button>' + chip;
    const moreActive = ['isler', 'notlar', 'bekleyenler', 'raporlar', 'ayarlar'].indexOf(r) >= 0, pc = pendingCount();
    $('#bottombar').innerHTML = BOTTOM.map((n) => '<a class="bb-item' + (n[0] === r ? ' active' : '') + '" href="#/' + n[0] + '">' + svg(ICON[n[0]], 22) + '<span>' + n[1] + '</span></a>').join('') +
      '<button class="bb-item' + (moreActive ? ' active' : '') + '" data-act="more">' + svg(ICON.more, 22) + '<span>Daha fazla</span>' + (pc ? '<b class="nbadge">' + pc + '</b>' : '') + '</button>';
  }

  /* ---------- Genel ---------- */
  const backupAge = () => { const t = Number((S.get().settings || {}).lastBackup) || 0; return t ? Math.floor((Date.now() - t) / 86400000) : null; };
  const backupText = () => { const d = backupAge(); return d === null ? 'Henüz yedek alınmadı' : d === 0 ? 'Son yedek: bugün' : 'Son yedek: ' + d + ' gün önce'; };
  const backupChip = (always) => { const d = backupAge(); if (!always && d !== null && d <= 14) return ''; return '<span class="chip' + (d === null || d > 14 ? ' warn' : ' ok') + '">' + backupText() + '</span>'; };
  function collectCard() {
    const cur = S.curYm(), ms = S.monthSummary(cur), dues = Number((S.get().settings || {}).monthlyDues) || 0;
    const pct = ms.expected ? Math.round(100 * ms.paid / ms.expected) : 0, wait = Math.max(0, ms.expected - ms.paid) * dues;
    const bk = APT.drive && APT.drive.state().email ? '' : backupChip(false);
    return '<section class="card collect"><div class="card-h"><b>' + esc(S.monthLabel(cur)) + ' tahsilatı</b>' + bk + '</div>' +
      '<div class="cl-big">' + ms.paid + ' / ' + ms.expected + ' <small>daire ödedi</small></div>' +
      '<div class="cl-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></div>' +
      '<div class="cl-sub">' + money(ms.gelir) + ' tahsil edildi' + (wait ? ' · ' + money(wait) + ' bekliyor' : ' · bekleyen yok') + '</div></section>';
  }
  /* genel arama */
  function searchHtml(q) {
    q = String(q || '').trim().toLocaleLowerCase('tr');
    if (q.length < 2) return '<p class="hint">En az 2 harf yazın. Daire, kişi, kullanıcı adı, plaka veya işlem açıklaması aranır.</p>';
    const has = (x) => String(x || '').toLocaleLowerCase('tr').indexOf(q) >= 0;
    const fl = S.flats().filter((f) => [f.no, f.name, f.ownerName, f.phone, f.ownerPhone, f.plate, f.job, f.emergencyName].some(has)).slice(0, 6);
    const us = S.users().filter((u) => has(u.username)).slice(0, 4);
    const tx = S.txs().filter((t) => [t.description, t.category].some(has)).slice(0, 6);
    const nt = notesList().filter((n) => [n.title, n.text].some(has)).slice(0, 4);
    const grp = (t, rows) => (rows.length ? '<h4 class="sr-h">' + t + '</h4>' + rows.join('') : '');
    const out = grp('Daireler', fl.map((f) => '<button type="button" class="lrow" data-act="sr-flat" data-id="' + f.id + '"><span class="who"><b>Daire ' + esc(f.no) + (who(f) ? ' · ' + esc(who(f)) : '') + '</b><small>' + esc(f.name ? f.role : 'Ev boş') + (f.phone ? ' · ' + esc(f.phone) : '') + '</small></span><span class="tag">Daire</span></button>')) +
      grp('Kullanıcılar', us.map((u) => { const fl2 = userFlats(u); return '<button type="button" class="lrow" data-act="sr-user" data-id="' + u.id + '"><span class="who"><b>@' + esc(u.username) + '</b><small>' + esc(u.role) + (fl2.length ? ' · Daire ' + fl2.map((x) => x.no).join(' + ') : '') + '</small></span><span class="tag">Kullanıcı</span></button>'; })) +
      grp('İşlemler', tx.map((t) => '<button type="button" class="lrow" data-act="sr-tx" data-id="' + t.id + '"><span class="who"><b>' + esc(t.description || t.category) + '</b><small>' + esc(fmtDate(t.date)) + ' · ' + esc(t.category) + '</small></span><span class="amt ' + (t.type === 'gelir' ? 'in' : 'out') + '">' + (t.type === 'gelir' ? '+' : '−') + money(t.amount) + '</span></button>'));
    const out2 = out + grp('Notlar', nt.map((n) => '<button type="button" class="lrow" data-act="sr-note" data-id="' + esc(n.id) + '"><span class="who"><b>' + esc(n.title) + '</b><small>' + esc((n.text || '').slice(0, 70)) + '</small></span><span class="tag">Not</span></button>'));
    return out2 || '<p class="empty">“' + esc(q) + '” için sonuç yok.</p>';
  }
  function openSearch() {
    openModal('<h2>Ara</h2><div class="searchbox"><input type="search" id="gs-q" placeholder="Daire, isim, kullanıcı, plaka, işlem…" autocomplete="off"></div><div id="gs-res">' + searchHtml('') + '</div><div class="actions"><span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Kapat</button></div>');
    setTimeout(() => { const i = document.getElementById('gs-q'); if (i) i.focus(); }, 30);
  }
  const fmtIban = (v) => String(v || '').replace(/\s+/g, '').replace(/(.{4})/g, '$1 ').trim();
  function viewOzet() {
    const st = S.get().settings, cur = S.curYm(), ms = S.monthSummary(cur), deb = S.debtors();
    const debt = deb.reduce((a, d) => a + d.amount, 0);
    const months = S.lastMonths(6);
    const max = Math.max(1, ...months.map((m) => Math.max(m.gelir, m.gider)));
    const today = S.clock.today();
    const kp = [
      ['Kasa bakiyesi', money(S.balance()), 'Bu ay net ' + money(ms.net), ms.net < 0 ? 'warn' : 'ok'],
      ['Bu ay tahsilat', money(ms.gelir), ms.paid + ' / ' + ms.expected + ' daire aidat ödedi', 'ok'],
      ['Bu ay gider', money(ms.gider), S.monthLabel(cur), 'muted'],
      ['Geciken aidat', money(debt), deb.length + ' daire borçlu', deb.length ? 'warn' : 'ok'],
    ];
    const moves = S.txs().slice(0, 5);
    return pendBar() + head('Genel', esc(S.monthLabel(cur)) + ' · ' + S.flats().length + ' daire', '<button class="btn primary" data-act="tx-new">+ Yeni kayıt</button>') +
      '<section class="kpis">' + kp.map((k) => '<div class="kpi"><div class="k-l">' + k[0] + '</div><div class="k-v">' + k[1] + '</div><div class="k-s ' + k[3] + '">' + esc(k[2]) + '</div></div>').join('') + '</section>' +
      collectCard() + annCard() +
      '<section class="cols"><div class="card grow2"><div class="card-h"><b>Gelir ve gider · son 6 ay</b><span class="legend"><i class="lg in"></i>Gelir<i class="lg out"></i>Gider</span></div>' +
      '<div class="bars">' + months.map((m) => '<div class="barcol"><div class="bar in" title="Gelir ' + money(m.gelir) + '" style="height:' + Math.max(m.gelir ? 2 : 0, Math.round(m.gelir / max * 100)) + '%"></div><div class="bar out" title="Gider ' + money(m.gider) + '" style="height:' + Math.max(m.gider ? 2 : 0, Math.round(m.gider / max * 100)) + '%"></div></div>').join('') + '</div>' +
      '<div class="barlabels">' + months.map((m) => '<div>' + S.monthShort(m.period) + '</div>').join('') + '</div></div>' +
      '<div class="card grow1"><div class="card-h"><b>Geciken aidatlar</b></div>' +
      (deb.length ? (() => { const seen = []; return prevRows().filter((r) => { if (seen.indexOf(r.flat.id) < 0) seen.push(r.flat.id); return seen.length <= 5; }); })().map((r) => '<div class="lrow static"><span class="who"><b>' + esc(r.prev ? (r.ct.name || 'İsimsiz') : (who(r.flat) || 'Daire ' + r.flat.no)) + '</b><small>Daire ' + esc(r.flat.no) + (r.prev ? ' · ' + prevTag(r.h) : '') + ' · ' + r.late.length + ' aylık borç</small></span><span class="amt warn">' + money(r.amount) + '</span></div>').join('') + '<a class="btn ghost full" href="#/aidat">Aidat takibine git</a>' : '<p class="empty">Geciken aidat yok.</p>') + '</div></section>' +
      openTasksCard() +
      '<section class="card"><div class="card-h"><b>Son hareketler</b><a href="#/kasa" class="link">Tümü</a></div>' +
      (moves.length ? moves.map(txRow).join('') : '<p class="empty">Henüz kayıt yok. “+ Yeni kayıt” ile başlayın.</p>') + '</section>';
  }
  function txRow(t) {
    const f = t.flatId ? S.flatById(t.flatId) : null;
    const sub = esc(t.category) + (f ? ' · Daire ' + esc(f.no) : '') + (t.period ? ' · ' + esc(S.monthShort(t.period)) + ' ' + t.period.slice(0, 4) : '');
    return '<button class="lrow" data-act="tx-open" data-id="' + t.id + '"><span class="date">' + shortDate(t.date) + '</span><span class="who"><b>' + esc(t.description || t.category) + '</b><small>' + sub + '</small></span><span class="amt ' + (t.type === 'gelir' ? 'in' : 'warn') + '">' + (t.type === 'gelir' ? '+' : '−') + money(t.amount) + '</span></button>';
  }

  /* ---------- Daireler ---------- */
  function flatListHtml() {
    const paid = S.paidSet();
    const q = ui.flatSearch.trim().toLowerCase();
    const rows = S.flats().map((f) => ({ f, late: S.flatLate(f, paid) })).filter((r) => {
      if (ui.flatFilter === 'owner' && r.f.role !== 'Ev sahibi') return false;
      if (ui.flatFilter === 'tenant' && r.f.role !== 'Kiracı') return false;
      if (ui.flatFilter === 'debt' && !r.late.length) return false;
      if (q && (r.f.no + ' ' + r.f.name + ' ' + r.f.phone + ' ' + r.f.plate + ' ' + (r.f.name ? '' : (r.f.ownerName || '') + ' ' + (r.f.ownerPhone || ''))).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    if (!rows.length) return '<p class="empty">Eşleşen daire yok.</p>';
    return rows.map((r) => {
      const f = r.f;
      const chip = f.manager ? '<span class="chip ok">Yönetici</span>' : f.noDues ? '<span class="chip muted">Muaf</span>' : r.late.length ? (() => { const ls = S.lateSplit(r.f, paid); return (ls.cur.length ? '<span class="chip warn">' + ls.cur.length + ' ay borç</span>' : '') + (r.late.length - ls.cur.length ? '<span class="chip warn">önceki: ' + (r.late.length - ls.cur.length) + ' ay</span>' : ''); })() : '<span class="chip ok">Güncel</span>';
      return '<button class="lrow flatrow" data-act="flat-open" data-id="' + f.id + '"><span class="no">' + esc(f.no) + '</span>' + (f.name ? '<span class="who"><b>' + esc(f.name) + '</b><small>' + esc(f.role) + ' · ' + esc(f.phone || 'telefon yok') + '</small>' + prevResLine(f) + '</span>' : '<span class="who"><b>' + esc(f.ownerName || 'Sakin bilgisi yok') + '</b><small>Daire boş' + (f.ownerName || f.ownerPhone ? ' · Ev sahibi · ' + esc(f.ownerPhone || 'telefon yok') : '') + '</small>' + prevResLine(f) + '</span>') + chip + '</button>';
    }).join('');
  }
  const prevKind = (h) => (h && h.role === 'Kiracı' ? 'kiracı' : h && h.role === 'Ev sahibi' ? 'ev sahibi' : 'sakin');
  const prevTag = (h) => 'Önceki ' + prevKind(h);
  const prevResLine = (f) => { const h = f.history || []; return h.length ? '<small class="prevres">' + prevTag(h[h.length - 1]) + ': ' + esc(h[h.length - 1].name || 'isimsiz') + (h[h.length - 1].to ? ' (' + esc(fmtDate(h[h.length - 1].to)) + ' tarihine kadar)' : '') + (h.length > 1 ? ' · +' + (h.length - 1) + ' kişi daha' : '') + '</small>' : ''; };
  function viewDaireler() {
    const all = S.flats();
    const ow = all.filter((f) => f.role === 'Ev sahibi').length;
    const chips = [['all', 'Tümü'], ['owner', 'Ev sahibi'], ['tenant', 'Kiracı'], ['debt', 'Borçlu']];
    return head('Daireler', all.length + ' daire · ' + ow + ' ev sahibi, ' + (all.length - ow) + ' kiracı', '<button class="btn primary" data-act="flat-new">+ Daire ekle</button>') +
      '<section class="card"><div class="toolbar"><input type="search" id="flat-q" aria-label="Ara" placeholder="Sakin, daire no, telefon veya plaka ara" value="' + esc(ui.flatSearch) + '">' +
      chips.map((c) => '<button class="pill' + (ui.flatFilter === c[0] ? ' on' : '') + '" data-act="flat-filter" data-v="' + c[0] + '">' + c[1] + '</button>').join('') + '</div>' +
      '<div id="flat-list">' + flatListHtml() + '</div></section>';
  }
  function infoCard(f) {
    const dues = Number(S.get().settings.monthlyDues) || 0, paid = S.paidSet(), late = S.flatLate(f, paid), ls = S.lateSplit(f, paid), ct = S.contactOf(f);
    const row = (l, v) => (v ? '<dt>' + l + '</dt><dd>' + v + '</dd>' : '');
    const tel = (n) => (n ? '<a href="tel:' + esc(String(n).replace(/[^\d+]/g, '')) + '">' + esc(n) + '</a>' : '');
    const wa = S.waUrl(ct.phone, '');
    const sub = [f.moveIn ? 'Giriş: ' + fmtDate(f.moveIn) : '', 'Aidat: ' + money(dues) + ' / ay'].filter(Boolean).join(' · ');
    return '<div class="infocard"><div class="infoh"><span class="infono">' + esc(f.no) + '</span><div><b>' + esc(ct.name || 'Sakin bilgisi yok') + (f.name ? ' <span class="chip">' + esc(f.role) + '</span>' : (ct.owner ? ' <span class="chip">Daire boş · Ev sahibi</span>' : '')) + '</b><small>' + esc(sub) + '</small></div></div>' +
      (ls.cur.length ? '<div class="debtbox"><span>Güncel borç · ' + ls.cur.length + ' ay · ' + esc(S.periodsLabel(ls.cur)) + '</span><b>' + money(ls.cur.length * dues) + '</b></div>' : '') + ls.prev.map((g) => '<div class="debtbox prevd"><span>' + prevTag(g.h) + ': ' + esc(g.h.name || 'isimsiz') + ' · ' + g.late.length + ' ay · ' + esc(S.periodsLabel(g.late)) + '</span><b>' + money(g.late.length * dues) + '</b></div>').join('') +
      '<dl class="infodl">' + row('Meslek', f.name ? esc(f.job) : '') + row('Telefon', tel(ct.phone)) + row('Plaka', esc(f.plate)) +
      (f.name && (f.ownerName || f.ownerPhone) ? row('Ev sahibi', esc(f.ownerName || '') + (f.ownerPhone ? ' · ' + esc(f.ownerPhone) : '')) : '') +
      row('Acil durum', esc(f.emergencyName || '') + (f.emergencyPhone ? ' · ' + esc(f.emergencyPhone) : '')) + row('Not', esc(f.note)) + '</dl>' +
      '<div class="actions wrapact">' + (ct.phone ? '<a class="btn primary" href="tel:' + esc(String(ct.phone).replace(/[^\d+]/g, '')) + '">Ara</a>' : '') + (wa ? '<a class="btn ghost" href="' + esc(wa) + '" target="_blank" rel="noopener">WhatsApp</a>' : '') +
      '<a class="btn ghost" href="#/raporlar" data-act="flat-statement" data-id="' + f.id + '">Hesap ekstresi</a><button type="button" class="btn ghost" data-act="flat-open" data-id="' + f.id + '">Düzenle</button></div></div>';
  }
  function moveForm(f) {
    const today = S.isoDate(S.clock.today()), has = !!(f.name || f.phone);
    const fld = (label, name, val, extra) => '<label class="f">' + label + '<input name="' + name + '" value="' + esc(val || '') + '" ' + (extra || '') + '></label>';
    return '<form data-form="flatmove" data-id="' + f.id + '"><h2>Daire ' + esc(f.no) + ' · Sakin değişti</h2>' +
      '<p class="muted">' + (has ? 'Şu anki sakin (' + esc(f.name || 'isimsiz') + ') geçmişe kaydedilir.' : 'Daire şu an boş.') + ' Aidat ödemeleri ve borçlar daireye bağlı olduğu için olduğu gibi kalır.</p>' +
      '<div class="two"><label class="f">Eski sakinin çıkış tarihi<input type="date" name="to" required value="' + today + '"></label><label class="f" data-sec="new">Yeni sakinin giriş tarihi<input type="date" name="moveIn" value="' + today + '"></label></div>' +
      (has ? '' : '<div class="histbox"><b>Daire boştu · önceki ev sahibi</b><p class="muted">Bu kişi geçmişe kaydedilir. Bilmiyorsanız boş bırakın; yine de bu tarihten önceki borçlar “Önceki ev sahibi”ne ait görünür.</p><div class="two">' + fld('Önceki ev sahibi', 'prevName', f.ownerName) + fld('Telefon', 'prevPhone', f.ownerPhone, 'type="tel" inputmode="tel"') + '</div></div>') +
      '<label class="f">Yeni durum<select name="role" data-change="move-role"><option>Ev sahibi</option><option>Kiracı</option>' + (has ? '<option>Ev boş</option>' : '') + '</select></label>' +
      '<div data-sec="new">' + fld('Yeni sakin adı soyadı', 'name', '') + fld('Telefon', 'phone', '', 'type="tel" inputmode="tel"') + '</div>' +
      '<div class="two" data-sec="own" hidden>' + fld('Ev sahibi adı soyadı', 'ownerName', has ? f.ownerName : '') + fld('Ev sahibi telefonu', 'ownerPhone', has ? f.ownerPhone : '', 'type="tel" inputmode="tel"') + '</div>' +
      '<p class="muted" data-sec="newnote">Durum “Ev sahibi” seçilirse yeni sakin aynı zamanda dairenin ev sahibi olarak kaydedilir. Ev boşaldıysa “Ev boş” seçin.</p>' +
      '<div class="actions"><span class="spacer"></span><button type="button" class="btn ghost" data-act="flat-open" data-id="' + f.id + '">Vazgeç</button><button class="btn primary">Değişikliği kaydet</button></div></form>';
  }
  function histAddForm(f) {
    return '<form data-form="histadd" data-id="' + f.id + '"><h2>Daire ' + esc(f.no) + ' · Önceki kişi ekle</h2><p class="muted">Geçmişte dairede oturmuş ya da dairenin sahibi olmuş birini ekleyin. Çıkış tarihinden önceki aylardaki borçlar bu kişiye ait görünür.</p>' +
      '<label class="f">Ad soyad<input name="name" required></label>' +
      '<div class="two"><label class="f">Statü<select name="role"><option>Ev sahibi</option><option>Kiracı</option></select></label><label class="f">Telefon<input name="phone" type="tel" inputmode="tel"></label></div>' +
      '<div class="two"><label class="f">Giriş tarihi (isteğe bağlı)<input type="date" name="from"></label><label class="f">Çıkış / devir tarihi<input type="date" name="to" required></label></div>' +
      '<div class="actions"><span class="spacer"></span><button type="button" class="btn ghost" data-act="flat-open" data-id="' + f.id + '">Vazgeç</button><button class="btn primary">Ekle</button></div></form>';
  }
  function flatForm(f) {
    const isNew = !f.id;
    const paid = S.paidSet();
    const late = isNew ? [] : S.flatLate(f, paid), ls = isNew ? { cur: [], prev: [] } : S.lateSplit(f, paid);
    const dues = Number(S.get().settings.monthlyDues) || 0;
    const fld = (label, name, val, extra) => '<label class="f">' + label + '<input name="' + name + '" value="' + esc(val || '') + '" ' + (extra || '') + '></label>';
    const stat = isNew ? (f.role || 'Ev sahibi') : (!f.name ? 'Ev boş' : f.role === 'Kiracı' ? 'Kiracı' : 'Ev sahibi');
    const hd = (c) => (c ? ' hidden' : '');
    return '<form data-form="flat" data-id="' + (f.id || '') + '"><h2>' + (isNew ? 'Yeni daire' : 'Daire ' + esc(f.no)) + '</h2>' +
      (ls.cur.length ? '<div class="debtbox"><span>Güncel borç · ' + ls.cur.length + ' ay</span><b>' + money(ls.cur.length * dues) + '</b></div>' : '') + ls.prev.map((g) => '<div class="debtbox prevd"><span>' + prevTag(g.h) + ': ' + esc(g.h.name || 'isimsiz') + ' · ' + g.late.length + ' ay</span><b>' + money(g.late.length * dues) + '</b></div>').join('') +
      (isNew ? '' : (() => { const ul = undoList().filter((e) => e.id === f.id).slice(-3).reverse(); return ul.length ? '<details class="undobox"><summary>Son değişiklikler · geri al</summary>' + ul.map((e, n) => '<div class="lrow static"><span class="who"><b>' + esc(e.label) + '</b></span>' + (n === 0 ? '<button type="button" class="btn ghost" data-act="flat-undo" data-id="' + f.id + '">↶ Geri al</button>' : '') + '</div>').join('') + '<p class="hint">Son 3 değişiklik, en yenisinden başlayarak sırayla geri alınır.</p></details>' : ''; })()) +
      '<div class="two">' + fld('Daire no', 'no', f.no, 'required') + '<label class="f">Statü<select name="role" data-change="flat-role"><option' + (stat === 'Ev sahibi' ? ' selected' : '') + '>Ev sahibi</option><option' + (stat === 'Kiracı' ? ' selected' : '') + '>Kiracı</option><option' + (stat === 'Ev boş' ? ' selected' : '') + '>Ev boş</option></select></label></div>' +
      '<div data-sec="res"' + hd(stat === 'Ev boş') + '>' + fld('Sakin adı soyadı', 'name', f.name) +
      fld('Meslek', 'job', f.job) +
      fld('Telefon', 'phone', f.phone, 'type="tel" inputmode="tel"') +
      fld('Araç plakası', 'plate', f.plate) + '</div>' +
      '<div class="two">' + '<label class="f" data-sec="res"' + hd(stat === 'Ev boş') + '>Giriş tarihi<input type="date" name="moveIn" value="' + esc(f.moveIn || '') + '"></label>' + '<label class="f">Aidat başlangıç ayı<input type="month" name="startMonth" value="' + esc(f.startMonth || '') + '"></label></div>' +
      '<div class="two" data-sec="own"' + hd(stat === 'Ev sahibi') + '>' + fld('Ev sahibi adı soyadı', 'ownerName', f.ownerName) + fld('Ev sahibi telefonu', 'ownerPhone', f.ownerPhone, 'type="tel" inputmode="tel"') + '</div>' +
      '<label class="f" data-sec="own"' + hd(stat === 'Ev sahibi') + '>Ev sahibi kullanıcısı<select name="ownerUser"><option value="">Yok</option>' + S.users().map((x) => '<option value="' + x.id + '"' + (f.ownerUser === x.id ? ' selected' : '') + '>@' + esc(x.username) + (userFlats(x).length ? ' · Daire ' + esc(userFlats(x).map((y) => y.no).join(' + ')) : '') + '</option>').join('') + '</select><small class="muted">Seçilen kullanıcı bu dairenin aidat ve katkı paylarını kendi ekranında görür. Ödeme düğmesi yalnızca ödeme kime aitse çıkar.</small></label>' +
      '<div class="two">' + fld('Acil durum kişisi', 'emergencyName', f.emergencyName) + fld('Acil durum telefonu', 'emergencyPhone', f.emergencyPhone, 'type="tel" inputmode="tel"') + '</div>' +
      '<label class="f">Not<textarea name="note" rows="2">' + esc(f.note || '') + '</textarea></label>' +
      (isNew ? '' : '<div class="histbox"><div class="histh"><b>Sakin geçmişi</b><span class="histbtns"><button type="button" class="btn ghost" data-act="hist-add" data-id="' + f.id + '">Önceki kişi ekle</button><button type="button" class="btn ghost" data-act="flat-change" data-id="' + f.id + '">Sakin değişti</button></span></div>' +
        ((f.history || []).length ? (f.history || []).map((h, i) => [h, i]).reverse().map((x) => { const h = x[0]; return '<div class="histrow"><div class="histline"><b>' + esc(h.name || 'İsimsiz') + '</b><button type="button" class="histdel" data-act="hist-del" data-id="' + f.id + '" data-i="' + x[1] + '" aria-label="Geçmiş kaydını sil">Sil</button></div><span>' + esc(h.role || '') + (h.from || h.to ? ' · ' + (h.from ? fmtDate(h.from) : '…') + ' – ' + (h.to ? fmtDate(h.to) : '…') : '') + '</span>' + (h.debt ? '<small>Çıkışta borç: ' + money(h.debt) + '</small>' : '') + '</div>'; }).join('') : '<p class="muted">Önceki sakin kaydı yok.</p>') + '</div>') +
      '<label class="chk"><input type="checkbox" name="manager" data-change="flat-mgr"' + (f.manager ? ' checked' : '') + '>Apartman yöneticisi</label>' + (S.managerFlat() && S.managerFlat().id !== f.id ? '<p class="muted mgrnote">Şu an yönetici: Daire ' + esc(S.managerFlat().no) + '. Burayı işaretlerseniz yöneticilik bu daireye geçer.</p>' : '') +
      '<label class="chk"><input type="checkbox" name="noDues"' + (f.noDues || f.manager ? ' checked' : '') + (f.manager ? ' disabled' : '') + '>Bu daire aidat takibi dışında</label>' +
      '<div class="actions">' + (isNew ? '' : '<button type="button" class="btn danger" data-act="flat-del" data-id="' + f.id + '">Sil</button>') +
      (isNew ? '' : '<a class="btn ghost" href="#/raporlar" data-act="flat-statement" data-id="' + f.id + '">Hesap ekstresi</a>') +
      '<span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Vazgeç</button><button class="btn primary">Kaydet</button></div></form>';
  }

  /* ---------- Gelir – Gider ---------- */
  function txFormHtml(t, modal) {
    const isNew = !t.id;
    const type = t.type || 'gider';
    const cats = type === 'gelir' ? GELIR_CATS : GIDER_CATS;
    const aidat = type === 'gelir' && t.category === 'Aidat';
    const flats = S.flats();
    return '<form data-form="tx" data-id="' + (t.id || '') + '">' + (modal ? '<h2>' + (isNew ? 'Yeni kayıt' : 'Kaydı düzenle') + '</h2>' : '<div class="card-h"><b>Yeni kayıt</b></div>') +
      '<div class="seg" role="radiogroup" aria-label="Tür"><label><input type="radio" name="type" value="gelir"' + (type === 'gelir' ? ' checked' : '') + '><span>Gelir</span></label><label><input type="radio" name="type" value="gider"' + (type === 'gider' ? ' checked' : '') + '><span>Gider</span></label></div>' +
      '<div class="two"><label class="f">Tarih<input type="date" name="date" required value="' + esc(t.date || S.isoDate(S.clock.today())) + '"></label><label class="f">Tutar (₺)<input name="amount" inputmode="decimal" required placeholder="0" value="' + esc(t.amount || t.amount === 0 ? String(t.amount).replace('.', ',') : '') + '"></label></div>' +
      '<label class="f">Kategori<select name="category">' + cats.map((c) => '<option' + (c === t.category ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + (t.category && !cats.includes(t.category) ? '<option selected data-legacy>' + esc(t.category) + '</option>' : '') + '</select></label>' +
      '<div class="two"><label class="f aidat-only"' + (aidat ? '' : ' hidden') + '>Daire<select name="flatId"><option value="">Seçin</option>' + flats.map((f) => '<option value="' + f.id + '"' + (f.id === t.flatId ? ' selected' : '') + '>Daire ' + esc(f.no) + (who(f) ? ' · ' + esc(who(f)) : '') + '</option>').join('') + '</select></label><label class="f"><span class="per-lbl">' + (aidat ? 'Aidat dönemi' : 'Ay (isteğe bağlı)') + '</span><input type="month" name="period" value="' + esc(t.period || '') + '"></label></div>' +
      '<label class="f">Açıklama<input name="description" value="' + esc(t.description || '') + '"></label>' +
      '<div class="actions">' + (isNew ? '' : '<button type="button" class="btn danger" data-act="tx-del" data-id="' + t.id + '">Sil</button>') + '<span class="spacer"></span>' + (modal ? '<button type="button" class="btn ghost" data-act="modal-close">Vazgeç</button>' : '') + '<button class="btn primary">Kaydet</button></div></form>';
  }
  function kasaPeriodOk(d) {
    const m = ui.kasaMode;
    if (m === 'month') return ui.kasaMonth === 'all' || d.startsWith(ui.kasaMonth);
    if (m === 'year') return d.startsWith(String(ui.kasaYear));
    if (m === 'months') return d.startsWith(String(ui.kasaYear)) && (!ui.kasaMonths.length || ui.kasaMonths.includes(d.slice(5, 7)));
    if (m === 'range') return (!ui.kasaFrom || d >= ui.kasaFrom) && (!ui.kasaTo || d <= ui.kasaTo);
    return true;
  }
  function kasaPeriodLabel() {
    const m = ui.kasaMode;
    if (m === 'month') return ui.kasaMonth === 'all' ? 'tum' : ui.kasaMonth;
    if (m === 'year') return String(ui.kasaYear);
    if (m === 'months') return ui.kasaYear + (ui.kasaMonths.length ? '-' + ui.kasaMonths.join('-') : '');
    if (m === 'range') return (ui.kasaFrom || 'baslangic') + '_' + (ui.kasaTo || 'bugun');
    return 'tum';
  }
  function kasaPeriodControls(months) {
    const yrs = Array.from(new Set(S.txs().map((t) => Number(t.date.slice(0, 4))).concat([S.clock.today().getFullYear()]))).sort((a, b) => b - a);
    if (!ui.kasaYear) ui.kasaYear = yrs[0];
    const modeSel = '<select aria-label="Dönem türü" data-change="kasa-mode">' + opts([['month', 'Ay'], ['year', 'Yıl'], ['months', 'Yılın seçili ayları'], ['range', 'Tarih aralığı'], ['all', 'Tüm zamanlar']], ui.kasaMode) + '</select>';
    const yearSel = '<select aria-label="Yıl" data-change="kasa-year">' + opts(yrs.map((y) => [y, y]), ui.kasaYear) + '</select>';
    let more = '';
    if (ui.kasaMode === 'month') more = '<select aria-label="Ay" data-change="kasa-month"><option value="all">Tüm aylar</option>' + opts(months.map((m) => [m, S.monthLabel(m)]), ui.kasaMonth) + '</select>';
    else if (ui.kasaMode === 'year') more = yearSel;
    else if (ui.kasaMode === 'months') more = yearSel;
    else if (ui.kasaMode === 'range') more = '<label class="inl">Başlangıç <input type="date" aria-label="Başlangıç tarihi" data-change="kasa-from" value="' + esc(ui.kasaFrom) + '"></label><label class="inl">Bitiş <input type="date" aria-label="Bitiş tarihi" data-change="kasa-to" value="' + esc(ui.kasaTo) + '"></label>';
    const chips = ui.kasaMode === 'months'
      ? '<div class="mchips" role="group" aria-label="Aylar">' + S.MONTHS_SHORT.map((n, i) => { const k = S.pad(i + 1); const on = ui.kasaMonths.includes(k); return '<button type="button" class="mchip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-act="kasa-mon" data-m="' + k + '">' + n + '</button>'; }).join('') +
        '<button type="button" class="mchip ghost" data-act="kasa-mon-all">' + (ui.kasaMonths.length ? 'Temizle' : 'Tüm yıl') + '</button></div>'
      : '';
    return modeSel + more + chips;
  }
  const flatText = (f) => (f ? f.no + ' ' + (f.name || '') + ' ' + (f.ownerName || '') + ' ' + (f.job || '') : '');
  function kasaFiltered() {
    const q = ui.kasaSearch.trim().toLowerCase();
    return S.txs().filter((t) => {
      if (!kasaPeriodOk(t.date)) return false;
      if (ui.kasaType !== 'all' && t.type !== ui.kasaType) return false;
      if (ui.kasaCat !== 'all' && t.category !== ui.kasaCat) return false;
      if (ui.kasaFlat !== 'all' && t.flatId !== ui.kasaFlat) return false;
      if (q && ((t.description || '') + ' ' + t.category + ' ' + flatText(t.flatId ? S.flatById(t.flatId) : null)).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function kasaListHtml() {
    const list = kasaFiltered();
    const g = list.filter((t) => t.type === 'gelir').reduce((a, t) => a + Number(t.amount), 0);
    const x = list.filter((t) => t.type === 'gider').reduce((a, t) => a + Number(t.amount), 0);
    return '<div class="sumrow"><span class="chip ok">Gelir ' + money(g) + '</span><span class="chip warn">Gider ' + money(x) + '</span><span class="chip muted">Net ' + money(g - x) + '</span></div>' +
      (list.length ? list.map(txRow).join('') : '<p class="empty">Bu filtreyle kayıt yok.</p>');
  }
  function viewKasa() {
    if (ui.kasaMonth == null) ui.kasaMonth = S.curYm();
    const months = Array.from(new Set(S.txs().map((t) => t.date.slice(0, 7)).concat([S.curYm()]))).sort().reverse();
    const allCats = Array.from(new Set(GELIR_CATS.concat(GIDER_CATS, S.txs().map((t) => t.category).filter(Boolean))));
    return head('Gelir – Gider', '', '<button class="btn ghost" data-act="kasa-csv">Excel\'e aktar</button>') +
      '<div class="kasa-stack"><section class="card formcard">' + txFormHtml({ type: 'gider' }, false) + '</section>' +
      '<section class="card grow2"><div class="toolbar"><input type="search" id="kasa-q" aria-label="Ara" placeholder="Açıklama, daire veya isim ara" value="' + esc(ui.kasaSearch) + '">' +
      kasaPeriodControls(months) +
      '<select aria-label="Tür" data-change="kasa-type">' + opts([['all', 'Tümü'], ['gelir', 'Gelir'], ['gider', 'Gider']], ui.kasaType) + '</select>' +
      '<select aria-label="Kategori" data-change="kasa-cat"><option value="all">Tüm kategoriler</option>' + opts(allCats.map((c) => [c, c]), ui.kasaCat) + '</select>' +
        '<select aria-label="Daire" data-change="kasa-flat"><option value="all">Tüm daireler</option>' + opts(S.flats().map((f) => [f.id, 'Daire ' + f.no + (who(f) ? ' · ' + who(f) : '')]), ui.kasaFlat) + '</select></div>' +
      '<div id="kasa-list">' + kasaListHtml() + '</div></section></div>';
  }

  /* ---------- Aidat Takibi ---------- */
  /* ---------- İşler ---------- */
  const PRIO = { high: ['Yüksek', 0], normal: ['Normal', 1], low: ['Düşük', 2] };
  const STAT = { open: 'Açık', doing: 'Devam ediyor', done: 'Tamamlandı' };
  const todayIso = () => S.isoDate(S.clock.today());
  const taskOverdue = (t) => t.status !== 'done' && t.due && t.due < todayIso();
  function taskSorted(list) {
    return list.slice().sort((a, b) =>
      (taskOverdue(b) ? 1 : 0) - (taskOverdue(a) ? 1 : 0) ||
      PRIO[a.priority || 'normal'][1] - PRIO[b.priority || 'normal'][1] ||
      (a.due || '9999').localeCompare(b.due || '9999') || (a.u || 0) - (b.u || 0));
  }
  function taskRow(t) {
    const done = t.status === 'done', od = taskOverdue(t);
    const parts = [];
    if (done) parts.push('Tamamlandı ' + (t.doneAt ? fmtDate(t.doneAt) : '') + (t.expenseTxId ? ' · Gider olarak kaydedildi' : ''));
    else parts.push(t.due ? 'Son tarih ' + fmtDate(t.due) : 'Son tarih yok');
    if (t.estimate > 0 && !done) parts.push('Tahmini ' + money(t.estimate));
    const shOn = t.share && t.share.on;
    if (shOn) { const sm = S.shareSummary(t); parts.push(sm.paidN + ' / ' + sm.n + ' daire ödedi · ' + money(sm.collected) + ' / ' + money(sm.target)); }
    const note = t.note ? String(t.note).split('\n')[0].slice(0, 70) : '';
    const chips = (shOn ? '<span class="chip">Katkı payı</span>' : '') + (od ? '<span class="chip warn">Geciken</span>' : '') + (t.status === 'doing' ? '<span class="chip">Devam ediyor</span>' : '') +
      (done ? '<span class="chip ok">Tamamlandı</span>' : '<span class="chip' + (t.priority === 'high' ? ' warn' : '') + '">' + PRIO[t.priority || 'normal'][0] + '</span>');
    return '<div class="lrow static taskrow' + (done ? ' tdone' : '') + '"><button type="button" class="tcheck' + (done ? ' on' : '') + '" data-act="task-toggle" data-id="' + t.id + '" aria-pressed="' + done + '" aria-label="' + esc(t.title) + (done ? ' – yeniden aç' : ' – tamamlandı olarak işaretle') + '">' + (done ? '✓' : '') + '</button>' +
      '<button type="button" class="who taskmain" data-act="task-open" data-id="' + t.id + '"><b>' + esc(t.title) + '</b>' + (note ? '<small>' + esc(note) + '</small>' : '') + '<small class="' + (od ? 'od' : '') + '">' + esc(parts.join(' · ')) + '</small></button>' +
      '<span class="tchips">' + chips + '</span></div>';
  }
  function taskListHtml() {
    const q = (ui.taskSearch || '').trim().toLowerCase();
    const all = S.tasks().filter((t) => !q || (t.title + ' ' + (t.note || '')).toLowerCase().indexOf(q) >= 0);
    const open = taskSorted(all.filter((t) => t.status !== 'done'));
    const done = all.filter((t) => t.status === 'done').sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
    const f = ui.taskFilter;
    let h = '';
    if (f !== 'done') h += open.map(taskRow).join('');
    if (f !== 'open' && done.length) h += (f === 'all' && open.length ? '<div class="tsect">TAMAMLANANLAR</div>' : '') + done.map(taskRow).join('');
    if (h) return h;
    if (q) return '<p class="empty">Eşleşen iş yok.</p>';
    return '<p class="empty">' + (f === 'done' ? 'Tamamlanan iş yok.' : f === 'open' ? 'Açık iş yok. “+ Yeni iş” ile ekleyin.' : 'Henüz iş eklenmedi.') + '</p>';
  }
  function viewIsler() {
    const all = S.tasks(), cur = S.curYm();
    const open = all.filter((t) => t.status !== 'done'), doing = open.filter((t) => t.status === 'doing').length;
    const late = open.filter(taskOverdue).length;
    const doneM = all.filter((t) => t.status === 'done' && (t.doneAt || '').slice(0, 7) === cur).length;
    const kp = [['Açık işler', String(open.length), doing + ' devam ediyor', 'muted'], ['Geciken', String(late), 'son tarihi geçti', late ? 'warn' : 'ok'], ['Bu ay tamamlanan', String(doneM), S.monthLabel(cur), 'muted']];
    return head('İşler', 'Apartman genelinde yapılacak işler', '<button class="btn primary" data-act="task-new">+ Yeni iş</button>') +
      '<section class="kpis">' + kp.map((k) => '<div class="kpi"><div class="k-l">' + k[0] + '</div><div class="k-v">' + k[1] + '</div><div class="k-s ' + k[3] + '">' + esc(k[2]) + '</div></div>').join('') + '</section>' +
      '<section class="card"><div class="toolbar"><input type="search" id="task-q" aria-label="İş ara" placeholder="İş ara" value="' + esc(ui.taskSearch) + '">' +
      '<div class="seg" role="radiogroup" aria-label="Göster">' + [['open', 'Açık'], ['done', 'Tamamlanan'], ['all', 'Tümü']].map((x) => '<label><input type="radio" name="tfilter" value="' + x[0] + '" data-change="task-filter"' + (ui.taskFilter === x[0] ? ' checked' : '') + '><span>' + x[1] + '</span></label>').join('') + '</div></div>' +
      '<div id="task-list">' + taskListHtml() + '</div></section>';
  }
  function openTasksCard() {
    const open = taskSorted(S.tasks().filter((t) => t.status !== 'done'));
    if (!open.length) return '';
    return '<section class="card"><div class="card-h"><b>Açık işler · ' + open.length + '</b><a href="#/isler" class="link">Tümü</a></div>' +
      open.slice(0, 3).map((t) => '<div class="lrow static"><span class="who"><b>' + esc(t.title) + '</b><small class="' + (taskOverdue(t) ? 'od' : '') + '">' + esc(t.due ? 'Son tarih ' + fmtDate(t.due) : 'Son tarih yok') + (t.status === 'doing' ? ' · Devam ediyor' : '') + '</small></span>' + (taskOverdue(t) ? '<span class="chip warn">Geciken</span>' : '') + '</div>').join('') + '</section>';
  }
  function shareFormPart(t) {
    const sh = t.share && t.share.on ? t.share : null, flats = S.flats(), ex = (sh && sh.exempt) || [];
    let prog = '';
    if (sh) {
      const sm = S.shareSummary(t), spent = t.expenseTxId ? ((S.txs().find((x) => x.id === t.expenseTxId) || {}).amount || 0) : 0;
      prog = '<div class="shareprog"><b>' + sm.paidN + ' / ' + sm.n + ' daire ödedi · ' + money(sm.collected) + ' / ' + money(sm.target) + ' toplandı</b><div class="sbar"><i style="width:' + (sm.target ? Math.min(100, Math.round(sm.collected / sm.target * 100)) : 0) + '%"></i></div>' +
        (sm.debtN ? '<small class="warn">' + sm.debtN + ' daire borçlu · ' + money(sm.debt) + '</small>' : '') +
        (spent ? '<small>Harcanan: ' + money(spent) + (spent > sm.collected ? ' · Kasadan karşılanan: ' + money(spent - sm.collected) : ' · Artan: ' + money(sm.collected - spent)) + '</small>' : '') + '</div>';
    }
    return '<div class="sharebox"><label class="chk"><input type="checkbox" name="shareOn" data-change="share-toggle"' + (sh ? ' checked' : '') + '> Daire başı katkı payı al</label>' +
      '<div data-sec="sharef"' + (sh ? '' : ' hidden') + '>' + prog +
      '<div class="two"><label class="f">Daire başı tutar (₺)<input name="shareAmount" inputmode="decimal" value="' + (sh && sh.amount > 0 ? esc(String(sh.amount).replace('.', ',')) : '') + '" placeholder="₺"></label><label class="f">Son ödeme tarihi<input type="date" name="shareDue" value="' + esc((sh && sh.due) || '') + '"></label></div>' +
      '<label class="chk"><input type="checkbox" name="ownerPays"' + (sh && sh.ownerPays ? ' checked' : '') + '> Kiracılı dairelerde bu payı ev sahibi öder</label><p class="muted">Ev sahibi dairede oturuyorsa fark olmaz, pay oturan kişiye (ev sahibine) yazılır. Kiracı oturan dairelerde pay ev sahibine yazılır; kiracıdan istenmez.</p>' +
      '<details class="exempt"><summary>Kapsam dışı daireler' + (ex.length ? ' (' + ex.length + ')' : '') + '</summary><div class="exgrid">' + flats.map((f) => '<label class="chk"><input type="checkbox" name="exempt" value="' + f.id + '"' + (ex.indexOf(f.id) >= 0 ? ' checked' : '') + '> Daire ' + esc(f.no) + (who(f) ? ' · ' + esc(who(f)) : '') + '</label>').join('') + '</div></details>' +
      '<p class="muted">Tutar her daire için eşittir. Aidat takibi dışındaki daireler otomatik kapsam dışıdır. Önceki sakin ayrımı için tamamlanma tarihi ile son ödeme tarihinden hangisi önceyse, o tarihte dairede oturan kişi borçlu sayılır.' + (sh ? ' · ' + S.shareSummary(t).n + ' daire × ' + money(sh.amount) + ' = ' + money(S.shareSummary(t).target) : '') + '</p></div></div>';
  }
  function taskForm(t) {
    const isNew = !t.id;
    return '<form data-form="task" data-id="' + (t.id || '') + '"><h2>' + (isNew ? 'Yeni iş' : 'İşi düzenle') + '</h2>' +
      '<p class="muted">Apartman genelinde yapılacak bir iş ekleyin.</p>' +
      '<label class="f">Başlık<input name="title" required value="' + esc(t.title || '') + '" placeholder="Örn. Asansör yıllık bakımı"></label>' +
      '<label class="f">Açıklama<textarea name="note" rows="3">' + esc(t.note || '') + '</textarea></label>' +
      '<div class="two"><label class="f">Öncelik<select name="priority">' + Object.keys(PRIO).map((k) => '<option value="' + k + '"' + ((t.priority || 'normal') === k ? ' selected' : '') + '>' + PRIO[k][0] + '</option>').join('') + '</select></label>' +
      '<label class="f">Durum<select name="status" data-change="task-status">' + Object.keys(STAT).map((k) => '<option value="' + k + '"' + ((t.status || 'open') === k ? ' selected' : '') + '>' + STAT[k] + '</option>').join('') + '</select></label></div>' +
      '<label class="f" data-sec="doneat"' + ((t.status || 'open') === 'done' ? '' : ' hidden') + '>Tamamlanma tarihi<input type="date" name="doneAt" value="' + esc(t.doneAt || todayIso()) + '"></label>' +
      '<div class="two"><label class="f">Son tarih (isteğe bağlı)<input type="date" name="due" value="' + esc(t.due || '') + '"></label>' +
      '<label class="f">Tahmini tutar (isteğe bağlı)<input name="estimate" inputmode="decimal" value="' + (t.estimate > 0 ? esc(String(t.estimate).replace('.', ',')) : '') + '" placeholder="₺"></label></div>' +
      shareFormPart(t) +
      '<label class="chk"><input type="checkbox" name="suggestExpense"' + (t.suggestExpense === false ? '' : ' checked') + '> Tamamlanınca gider olarak kaydetmeyi öner</label>' +
      '<div class="actions">' + (isNew ? '' : '<button type="button" class="btn danger" data-act="task-del" data-id="' + t.id + '">Sil</button>') + '<span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Vazgeç</button><button class="btn primary">Kaydet</button></div></form>';
  }
  function completeTask(id) {
    const t = S.taskById(id);
    if (!t) return;
    S.updateTask(id, { status: 'done', doneAt: todayIso() });
    render();
    const nt = S.taskById(id);
    if (nt.suggestExpense !== false && !nt.expenseTxId) openModal(taskExpForm(nt)); else toast('İş tamamlandı');
  }
  function taskExpForm(t) {
    return '<form data-form="taskexp" data-id="' + t.id + '"><h2>Gider olarak kaydedilsin mi?</h2><p class="muted">“' + esc(t.title) + '” tamamlandı. Giderini Gelir – Gider\'e ekleyebilirsiniz.</p>' +
      '<div class="two"><label class="f">Tarih<input type="date" name="date" required value="' + esc(t.doneAt || todayIso()) + '"></label><label class="f">Tutar (₺)<input name="amount" inputmode="decimal" required placeholder="Tutarı yazın" value="' + esc(t.estimate > 0 ? String(t.estimate).replace('.', ',') : '') + '"></label></div>' +
      '<label class="f">Kategori<select name="category">' + GIDER_CATS.map((c) => '<option' + (c === 'Bakım – Onarım' ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></label>' +
      '<label class="f">Açıklama<input name="description" value="' + esc(t.title) + '"></label>' +
      '<div class="actions"><span class="spacer"></span><button type="button" class="btn ghost" data-act="task-exp-skip" data-id="' + t.id + '">Hayır, kaydetme</button><button class="btn primary">Gider olarak kaydet</button></div></form>';
  }

  const tabsHtml = (cur) => '<div class="tabsw no-print" role="tablist"><button type="button" role="tab" class="' + (cur === 'aidat' ? 'on' : '') + '" data-act="aidat-tab" data-v="aidat">Aidat</button><button type="button" role="tab" class="' + (cur === 'borc' ? 'on' : '') + '" data-act="aidat-tab" data-v="borc">Katkı payı</button></div>';
  let borcRows = null;
  const borcMatch = (f) => {
    const q = (ui.borcSearch || '').trim().toLowerCase();
    if (!q) return true;
    return (flatText(f) + ' ' + (f.name ? (f.phone || '') : (f.ownerPhone || ''))).toLowerCase().indexOf(q) >= 0;
  };
  const cw = () => { try { return JSON.parse(localStorage.getItem('apt-borc-cw') || '{}') || {}; } catch (e) { return {}; } };
  function viewBorc() {
    const tasks = S.shareTasks(), flats = S.flats();
    const sums = tasks.map((t) => S.shareSummary(t));
    const open = sums.filter((x) => x.collected < x.target).length;
    const target = sums.reduce((a, x) => a + x.target, 0), coll = sums.reduce((a, x) => a + x.collected, 0);
    const sd = S.shareDebts(), debtShare = sd.reduce((a, d) => a + d.rest, 0), debtAidat = S.debtors().reduce((a, d) => a + d.amount, 0);
    const debtFlatN = new Set(sd.map((d) => d.flat.id)).size;
    const kp = [['Açık katkı payı', open + ' iş', tasks.length + ' iş takipte', 'muted'], ['Toplanan / hedef', money(coll) + ' / ' + money(target), target ? '%' + Math.round(coll / target * 100) + ' toplandı' : '—', 'ok'], ['Katkı payı borçlu daire', String(debtFlatN), money(debtShare), debtFlatN ? 'warn' : 'ok'], ['Aidat + katkı payı borcu', money(debtAidat + debtShare), 'Aidat ' + money(debtAidat) + ' · Katkı ' + money(debtShare), debtAidat + debtShare ? 'warn' : 'ok']];
    const buildRows = () => flats.filter(borcMatch).map((f) => {
      let restSum = 0;
      const cells = tasks.map((t) => {
        if (S.shareFlats(t).indexOf(f) < 0) return '<td class="na">·</td>';
        const st = S.shareState(t, f);
        if (st.overdue) restSum += st.rest;
        const pr = (st.state === 'due' || st.state === 'part') ? S.residentForDate(f, S.shareDate(t)) : null;
        const lab = st.state === 'ok' ? 'Öd.' : st.state === 'part' ? money(st.paid) + ' / ' + money(st.amount) + '<small>kısmi</small>' : st.state === 'due' ? 'Borç' : '–';
        const lab2 = lab + (S.shareOwnerPays(t, f) && st.state !== 'ok' && st.state !== 'part' ? '<small>ev sahibi</small>' : '');
        return '<td><button class="cell ' + (st.state === 'ok' ? 'ok' : st.state === 'part' ? 'part' : st.state === 'due' ? 'due' : 'fut') + (pr ? ' prev' : '') + '" data-act="share-pay" data-task="' + t.id + '" data-flat="' + f.id + '"' + (pr ? ' title="' + prevTag(pr) + ': ' + esc(pr.name || 'isimsiz') + '"' : '') + ' aria-label="Daire ' + esc(f.no) + ' ' + esc(t.title) + '">' + lab2 + '</button></td>';
      }).join('');
      return '<tr><th scope="row"><b>' + esc(f.no) + '</b> · ' + (who(f) ? '<button type="button" class="skname" data-act="flat-info" data-id="' + f.id + '">' + esc(who(f)) + '</button>' : '—') + '</th>' + cells + '<td class="tot ' + (restSum ? 'warn' : '') + '">' + (restSum ? money(restSum) : '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="' + (tasks.length + 2) + '" class="empty">Eşleşen daire yok.</td></tr>';
    borcRows = buildRows;
    const body = !tasks.length
      ? '<section class="card"><p class="empty">Henüz katkı payı toplanan bir iş yok. <a href="#/isler">İşler</a> sayfasında bir işi açıp “Daire başı katkı payı al” seçeneğini işaretleyin.</p></section>'
      : '<section class="card"><div class="toolbar"><input type="search" id="borc-q" aria-label="Ara" placeholder="Daire no veya isim ara" value="' + esc(ui.borcSearch || '') + '"></div><div class="scroll"><table class="matrix borcm" style="--nw:' + (cw().name || 170) + 'px"><thead><tr><th scope="col" class="nth">Daire · Sakin<i class="rsz" data-rz="name"></i></th>' +
        tasks.map((t) => '<th scope="col" class="shth" style="width:' + (cw()[t.id] || 140) + 'px;min-width:' + (cw()[t.id] || 140) + 'px;max-width:' + (cw()[t.id] || 140) + 'px"><i class="rsz" data-rz="' + t.id + '"></i><button type="button" class="skname" data-act="task-open" data-id="' + t.id + '">' + esc(t.title) + '</button><small>' + money(t.share.amount) + (t.share.due ? ' · son ' + fmtDate(t.share.due) : '') + '</small></th>').join('') + '<th scope="col">Borç</th></tr></thead><tbody id="borc-body">' + buildRows() + '</tbody></table></div>' +
        '<div class="legend2"><span><b class="ok">Öd.</b> ödendi</span><span><b class="part">₺ / ₺</b> kısmi ödeme</span><span><b class="due">Borç</b> vadesi geçmiş</span><span><b>–</b> vadesi gelmedi</span><span><b>·</b> kapsam dışı</span></div></section>';
    const prevS = S.shareDebts(true).filter((d) => d.h), prevSum = prevS.reduce((a, d) => a + d.rest, 0);
    const prevBox = prevS.length ? '<section class="prevbox"><h3><span>Önceki sakin / ev sahibinden kalan katkı payı borçları</span><b>' + money(prevSum) + '</b></h3>' + prevS.map((d) => '<div class="prow"><span class="no">' + esc(d.flat.no) + '</span><span class="who"><b>' + esc(d.h.name || 'İsimsiz') + '</b> <span class="ptg">' + prevTag(d.h) + '</span><small>Daire ' + esc(d.flat.no) + (who(d.flat) ? ' · şimdiki: ' + esc(who(d.flat)) : '') + ' · ' + esc(d.task.title) + (d.paid > 0 ? ' · ödenen ' + money(d.paid) : '') + '</small></span><span class="amt warn">' + money(d.rest) + '</span><button type="button" class="btn primary" data-act="share-pay" data-task="' + d.task.id + '" data-flat="' + d.flat.id + '">Ödeme gir</button></div>').join('') + '</section>' : '';
    return head('Aidat / Borç', 'Aidat ve işlere bağlı katkı payları · hücreye dokunarak ödeme girin') + tabsHtml('borc') +
      '<section class="kpis three">' + kp.map((k) => '<div class="kpi"><div class="k-l">' + k[0] + '</div><div class="k-v">' + k[1] + '</div><div class="k-s ' + k[3] + '">' + esc(k[2]) + '</div></div>').join('') + '</section>' + prevBox + body;
  }
  function shareForm(flatId, taskId) {
    const f = S.flatById(flatId), t = S.taskById(taskId);
    if (!f || !t || !t.share) return '<p class="muted">Kayıt bulunamadı.</p>';
    const st = S.shareState(t, f), pays = S.sharePayments(t, f.id).sort((a, b) => (a.date < b.date ? -1 : 1));
    const pr = S.residentForDate(f, S.shareDate(t));
    return '<form data-form="sharepay" data-flat="' + f.id + '" data-task="' + t.id + '"><h2>Daire ' + esc(f.no) + ' · ' + esc(t.title) + '</h2><p class="sub">' + (pr ? '<b>' + prevTag(pr) + ': ' + esc(pr.name || 'isimsiz') + '</b>' + (who(f) ? ' · şimdiki sakin: ' + esc(who(f)) : '') : (who(f) ? esc(who(f)) : '')) + ' · Katkı payı ' + money(st.amount) + (t.share.due ? ' · son ödeme ' + fmtDate(t.share.due) : '') + '</p>' +
      (S.shareOwnerPays(t, f) ? '<p class="hint">Kiracılı daire: bu pay ev sahibine yazılır (kiracıdan istenmez).</p>' : '') +
      (st.rest <= 0 ? '<div class="debtbox ok"><span>Tamamı ödenmiş</span><b>' + money(st.paid) + '</b></div>' : '<div class="debtbox"><span>Kalan' + (st.paid > 0 ? ' · ödenen ' + money(st.paid) : '') + '</span><b>' + money(st.rest) + '</b></div>') +
      (pays.length ? '<div class="histbox"><b>Yapılan ödemeler</b>' + pays.map((x) => '<div class="histrow"><div class="histline"><b>' + money(x.amount) + '</b><span>' + esc(fmtDate(x.date)) + '</span><button type="button" class="histdel" data-act="share-del" data-id="' + x.id + '" data-flat="' + f.id + '" data-task="' + t.id + '">Sil</button></div></div>').join('') + '</div>' : '') +
      '<div class="two"><label class="f">Ödeme tarihi<input type="date" name="date" required value="' + todayIso() + '"></label><label class="f">Tutar (₺)<input name="amount" inputmode="decimal" required value="' + (st.rest > 0 ? esc(String(st.rest).replace('.', ',')) : '') + '"></label></div>' +
      '<p class="muted">Kısmi ödeme için tutarı düşürün; kalan borç olarak görünür.</p>' +
      '<div class="actions"><span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Kapat</button><button class="btn primary">Ödemeyi kaydet</button></div></form>';
  }
  let aidatRows = null;
  let prevFlatIds = {};
  const aidatMatch = (f) => {
    if (ui.aidatPrevOnly && !prevFlatIds[f.id]) return false;
    const q = (ui.aidatSearch || '').trim().toLowerCase();
    if (!q) return true;
    return (flatText(f) + ' ' + (f.name ? (f.phone || '') : (f.ownerPhone || ''))).toLowerCase().indexOf(q) >= 0;
  };
  function viewAidat() { return ui.aidatTab === 'borc' ? viewBorc() : viewAidatMain(); }
  function viewAidatMain() {
    const cy = S.clock.today().getFullYear();
    if (!ui.aidatYear) ui.aidatYear = cy;
    const y = ui.aidatYear, months = S.yearMonths(y), paid = S.paidSet(), flats = S.flats();
    const dues = Number(S.get().settings.monthlyDues) || 0;
    const ms = S.monthSummary(S.curYm());
    const deb = S.debtors();
    const debt = deb.reduce((a, d) => a + d.amount, 0);
    let yearTotal = 0;
    S.txs().forEach((t) => { if (t.type === 'gelir' && t.category === 'Aidat' && t.period && t.period.startsWith(String(y))) yearTotal += Number(t.amount); });
    const rate = ms.expected ? Math.round(ms.paid / ms.expected * 100) : 0;
    const prevD = prevRows().filter((r) => r.prev), prevAmt = {};
    prevFlatIds = {}; prevD.forEach((r) => { prevFlatIds[r.flat.id] = 1; prevAmt[r.flat.id] = (prevAmt[r.flat.id] || 0) + r.amount; });
    const prevSum = prevD.reduce((a, r) => a + r.amount, 0);
    const kp = [['Bu ay tahsilat oranı', '%' + rate, ms.paid + ' / ' + ms.expected + ' daire ödedi', 'ok'], ['Gecikmiş toplam borç', money(debt), deb.length + ' daire', deb.length ? 'warn' : 'ok'], [y + ' yılı tahsil edilen aidat', money(yearTotal), 'Aylık aidat ' + money(dues), 'muted']];
    if (prevD.length) kp.splice(2, 0, ['Önceki sakinlerden kalan', money(prevSum), Object.keys(prevFlatIds).length + ' daire · ' + prevD.length + ' kişi', 'warn']);
    const buildRows = () => !flats.length ? '<tr><td colspan="13" class="empty">Önce Daireler bölümünden daire ekleyin.</td></tr>' : flats.filter(aidatMatch).map((f) => {
      const start = S.flatStart(f);
      const cells = months.map((p) => {
        if (f.noDues || p < start) return '<td class="na">·</td>';
        const isPaid = paid.has(f.id + '|' + p);
        if (isPaid) {
          return '<td><button class="cell ok" data-act="pay-open" data-flat="' + f.id + '" data-period="' + p + '" aria-label="Daire ' + esc(f.no) + ' ' + S.monthLabel(p) + ' ödendi">Öd.</button></td>';
        }
        if (S.isOverdue(p)) {
          const pr = S.residentFor(f, p);
          return '<td><button class="cell due' + (pr ? ' prev' : '') + '" data-act="pay-open" data-flat="' + f.id + '" data-period="' + p + '"' + (pr ? ' title="' + prevTag(pr) + ': ' + esc(pr.name || 'isimsiz') + '"' : '') + ' aria-label="Daire ' + esc(f.no) + ' ' + S.monthLabel(p) + (pr ? ' borç, ' + prevTag(pr).toLowerCase() + ' ' + esc(pr.name || '') : ' borç') + '">Borç</button></td>';
        }
        return '<td><button class="cell fut" data-act="pay-open" data-flat="' + f.id + '" data-period="' + p + '" aria-label="Daire ' + esc(f.no) + ' ' + S.monthLabel(p) + ' henüz vadesi gelmedi">–</button></td>';
      }).join('');
      const late = S.flatLate(f, paid), prevN = late.filter((p) => S.residentFor(f, p)).length, curN = late.length - prevN;
      const pg = []; late.forEach((p) => { const r = S.residentFor(f, p); if (!r) return; let g = pg.find((x) => x.r === r); if (!g) pg.push(g = { r, n: 0 }); g.n++; });
      const split = prevN ? '<small class="split">' + pg.map((g) => esc(g.r.name || 'Önceki sakin') + ' (' + prevKind(g.r) + '): ' + g.n + ' ay (' + money(g.n * dues) + ')').join(' · ') + (curN ? ' · ' + esc(who(f) || 'Şimdiki') + ': ' + curN + ' ay (' + money(curN * dues) + ')' : '') + '</small>' : '';
      return '<tr><th scope="row"><b>' + esc(f.no) + '</b> · ' + (who(f) ? '<button type="button" class="skname" data-act="flat-info" data-id="' + f.id + '">' + esc(who(f)) + '</button>' : '—') + (prevAmt[f.id] ? ' <span class="ptg">Önceki borç ' + money(prevAmt[f.id]) + '</span>' : '') + split + '</th>' + cells + '</tr>';
    }).join('') || '<tr><td colspan="13" class="empty">Eşleşen daire yok.</td></tr>';
    const rows = buildRows();
    aidatRows = buildRows;
    return head('Aidat / Borç · ' + y, 'Aylık aidat: ' + money(dues) + ' · hücreye dokunarak ödeme girin', '<select aria-label="Yıl" data-change="aidat-year">' + opts(yearsList().map((v) => [v, v]), y) + '</select>') +
      tabsHtml('aidat') +
      '<section class="kpis three">' + kp.map((k) => '<div class="kpi"><div class="k-l">' + k[0] + '</div><div class="k-v">' + k[1] + '</div><div class="k-s ' + k[3] + '">' + esc(k[2]) + '</div></div>').join('') + '</section>' +
      (prevD.length ? '<section class="prevbox"><h3><span>Önceki sakin / ev sahibinden kalan borçlar</span><b>' + money(prevSum) + '</b></h3>' + prevD.map((r) => '<div class="prow"><span class="no">' + esc(r.flat.no) + '</span><span class="who"><b>' + esc(r.ct.name || 'İsimsiz') + '</b> <span class="ptg">' + prevTag(r.h) + '</span><small>Daire ' + esc(r.flat.no) + (who(r.flat) ? ' · şimdiki: ' + esc(who(r.flat)) : '') + ' · ' + esc(S.periodsLabel(r.late)) + ' · ' + r.late.length + ' ay</small></span><span class="amt warn">' + money(r.amount) + '</span><button type="button" class="btn primary" data-act="pay-open" data-flat="' + r.flat.id + '" data-period="' + r.late[0] + '">Ödeme gir</button></div>').join('') + '</section>' : '') +
      '<section class="card"><div class="toolbar"><input type="search" id="aidat-q" aria-label="Ara" placeholder="Daire no veya isim ara" value="' + esc(ui.aidatSearch || '') + '">' + (prevD.length ? '<button type="button" class="btn ghost prevonly' + (ui.aidatPrevOnly ? ' on' : '') + '" data-act="aidat-prevonly">⚑ Sadece önceki sakin borcu olanlar (' + Object.keys(prevFlatIds).length + ')</button>' : '') + '</div><div class="scroll"><table class="matrix"><thead><tr><th scope="col">Daire · Sakin</th>' + months.map((p) => '<th scope="col" class="' + (p === S.curYm() ? 'curm' : '') + '">' + S.monthShort(p) + '</th>').join('') + '</tr></thead><tbody id="aidat-body">' +
      (rows || '<tr><td colspan="13" class="empty">Önce Daireler bölümünden daire ekleyin.</td></tr>') + '</tbody></table></div>' +
      '<div class="legend2"><span><b class="ok">Öd.</b> ödendi</span><span><b class="due">Borç</b> vadesi geçmiş</span>' + (S.flats().some((f) => (f.history || []).length) ? '<span><b class="due prev">Borç</b> önceki sakinden kalan</span>' : '') + '<span><b>–</b> vadesi gelmedi</span><span><b>·</b> takip dışı</span></div></section>';
  }
  function payForm(flatId, period) {
    const f = S.flatById(flatId);
    const ex = S.txs().find((t) => t.type === 'gelir' && t.category === 'Aidat' && t.flatId === flatId && t.period === period);
    const dues = Number(S.get().settings.monthlyDues) || 0;
    return '<form data-form="pay" data-flat="' + flatId + '" data-period="' + period + '" data-tx="' + (ex ? ex.id : '') + '"><h2>Daire ' + esc(f.no) + ' · ' + esc(S.monthLabel(period)) + '</h2><p class="sub">' + (who(f) ? esc(who(f)) : '') + '</p>' + (!ex && S.residentFor(f, period) ? '<p class="muted">Bu borç önceki sakine (' + esc(S.residentFor(f, period).name || 'isimsiz') + ') ait.</p>' : '') +
      (ex ? '<div class="debtbox ok"><span>Bu ay ödenmiş</span><b>' + money(ex.amount) + '</b></div>' : '<div class="debtbox"><span>Ödenmemiş</span><b>' + money(dues) + '</b></div>') +
      '<div class="two"><label class="f">Ödeme tarihi<input type="date" name="date" required value="' + esc(ex ? ex.date : S.isoDate(S.clock.today())) + '"></label><label class="f">Tutar (₺)<input name="amount" inputmode="decimal" required value="' + esc(String(ex ? ex.amount : dues).replace('.', ',')) + '"></label></div>' +
      '<div class="actions">' + (ex ? '<button type="button" class="btn danger" data-act="pay-del" data-id="' + ex.id + '">Ödemeyi sil</button>' : '') + '<span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Vazgeç</button><button class="btn primary">' + (ex ? 'Güncelle' : 'Ödendi olarak kaydet') + '</button></div></form>';
  }

  function prevRows() {
    const dues = Number(S.get().settings.monthlyDues) || 0, out = [];
    S.debtors().forEach((d) => {
      const f = d.flat, hist = f.history || [], groups = {};
      d.late.forEach((p) => { const r = S.residentFor(f, p), g = r ? 'h' + hist.indexOf(r) : 'cur'; (groups[g] = groups[g] || []).push(p); });
      Object.keys(groups).sort((x, y) => (x === 'cur') - (y === 'cur') || x.localeCompare(y)).forEach((g) => {
        const late = groups[g], row = { flat: f, late, amount: late.length * dues, grp: g, prev: g !== 'cur' };
        if (g === 'cur') row.ct = S.contactOf(f); else { const h = hist[Number(g.slice(1))] || {}; row.ct = { name: h.name || '', phone: h.phone || '', owner: false }; row.h = h; }
        out.push(row);
      });
    });
    return out;
  }


  /* ---------- Raporlar ---------- */
  const REPORTS = [
    ['aylik', 'Aylık yönetim raporu', 'Gelir, gider, kasa ve borçlular tek sayfada'],
    ['yillik', 'Yıllık gelir – gider özeti', 'Ay ay karşılaştırma, kategori toplamları'],
    ['aidat', 'Aidat durum raporu', 'Daire bazında ödenen ve geciken aidatlar'],
    ['katki', 'Katkı payı raporu', 'İşlere göre toplanan, kalan ve borçlu daireler'],
    ['ekstre', 'Daire hesap ekstresi', 'Seçilen dairenin aidat ve katkı payı geçmişi'],
    ['sakin', 'Sakin ve araç listesi', 'Telefon, plaka ve acil durum kişileri'],
  ];
  function table(headers, rows, cls) {
    return '<table class="rt ' + (cls || '') + '"><thead><tr>' + headers.map((h, i) => '<th' + (h[1] ? ' class="r"' : '') + '>' + esc(h[0]) + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map((r) => '<tr>' + r.map((c, i) => '<td' + (headers[i][1] ? ' class="r"' : '') + '>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  }
  const mgrName = () => { const m = S.managerFlat(); return m ? (m.name || m.ownerName || '') : ''; };
  function paperHead(title, sub) {
    const st = S.get().settings;
    return '<div class="ph"><div><div class="pt">' + esc(title) + '</div><div class="ps">' + esc(st.apartmentName) + ' · ' + esc(sub) + '</div></div><div class="pd">Hazırlayan: ' + esc(mgrName() || 'Apartman yöneticisi') + '<br>Tarih: ' + fmtDate(S.isoDate(S.clock.today())) + '</div></div>';
  }
  function catBars(cats) {
    const max = Math.max(1, ...cats.map((c) => c.amount));
    return cats.length ? cats.map((c) => '<div class="cb"><span>' + esc(c.name) + '</span><div class="cbt"><div style="width:' + Math.round(c.amount / max * 100) + '%"></div></div><b>' + money(c.amount) + '</b></div>').join('') : '<p class="muted">Kayıt yok.</p>';
  }
  function debtTable() {
    const rows = prevRows();
    return rows.length ? table([['Daire'], ['Borçlu'], ['Borç dönemi'], ['Tutar', 1]], rows.map((r) => [esc(r.flat.no), r.prev ? esc(r.ct.name || 'İsimsiz') + '<span class="ptag">' + prevTag(r.h) + '</span>' : esc(who(r.flat) || '—'), esc(S.periodsLabel(r.late)), money(r.amount)])) : '<p class="muted">Borcu olan daire yok.</p>';
  }
  function sumBoxes(arr) { return '<div class="sb">' + arr.map((a) => '<div><small>' + a[0] + '</small><b>' + a[1] + '</b></div>').join('') + '</div>'; }


  const shStateTxt = (st) => (st.rest <= 0 ? 'Ödendi' : st.paid > 0 ? 'Kısmi' : st.overdue ? '<b class="due">Borç</b>' : 'Vadesi gelmedi');
  function katkiDebtTable() {
    const sd = S.shareDebts(true);
    if (!sd.length) return '<p class="muted">Katkı payı borcu yok.</p>';
    return table([['Daire'], ['Borçlu'], ['İş'], ['Kalan', 1]], sd.map((d) => [esc(d.flat.no), esc(d.h ? (d.h.name || 'İsimsiz') + ' (' + prevKind(d.h) + ')' : who(d.flat) || '—'), esc(d.task.title), money(d.rest)]));
  }
  function buildReport() {
    const id = ui.report, cur = S.curYm(), cy = String(S.clock.today().getFullYear());
    if (!ui.repMonth) ui.repMonth = cur;
    if (!ui.repYear) ui.repYear = cy;
    if (!ui.repFlat || !S.flatById(ui.repFlat)) ui.repFlat = (S.flats()[0] || {}).id || '';
    const dues = Number(S.get().settings.monthlyDues) || 0;
    if (id === 'aylik') {
      const p = ui.repMonth, ms = S.monthSummary(p), cats = S.categoryTotals(p + '-01', p + '-31', 'gider');
      const list = S.txs().filter((t) => t.date.startsWith(p)).reverse();
      return {
        file: 'aylik-rapor-' + p,
        csv: [['Tarih', 'Tür', 'Kategori', 'Daire', 'Ay', 'Açıklama', 'Tutar']].concat(list.map((t) => [fmtDate(t.date), t.type, t.category, t.flatId ? (S.flatById(t.flatId) || {}).no : '', t.period ? S.monthLabel(t.period) : '', t.description, numCsv(t.amount)])),
        html: paperHead('Aylık Yönetim Raporu', S.monthLabel(p)) + sumBoxes([['Gelir', money(ms.gelir)], ['Gider', money(ms.gider)], ['Net', money(ms.net)], ['Kasa bakiyesi', money(S.balance())]]) +
          '<h3>Giderlerin dağılımı</h3>' + catBars(cats) + '<h3>İşlemler</h3>' +
          (list.length ? table([['Tarih'], ['Açıklama'], ['Kategori'], ['Tutar', 1]], list.map((t) => [fmtDate(t.date), esc(t.description || t.category), esc(t.category), (t.type === 'gelir' ? '+' : '−') + money(t.amount)])) : '<p class="muted">Bu ay kayıt yok.</p>') +
          '<h3>Borcu bulunan daireler (güncel)</h3>' + debtTable() + (S.shareTasks().length ? '<h3>Katkı payı borçları</h3>' + katkiDebtTable() : ''),
      };
    }
    if (id === 'yillik') {
      const y = ui.repYear, ms = S.yearMonths(y).map((p) => Object.assign({ p }, S.monthSummary(p)));
      const tg = ms.reduce((a, m) => a + m.gelir, 0), tx = ms.reduce((a, m) => a + m.gider, 0);
      const cg = S.categoryTotals(y + '-01-01', y + '-12-31', 'gelir'), cx = S.categoryTotals(y + '-01-01', y + '-12-31', 'gider');
      return {
        file: 'yillik-ozet-' + y,
        csv: [['Ay', 'Gelir', 'Gider', 'Net']].concat(ms.map((m) => [S.monthLabel(m.p), numCsv(m.gelir), numCsv(m.gider), numCsv(m.net)]), [['Toplam', numCsv(tg), numCsv(tx), numCsv(tg - tx)]]),
        html: paperHead('Yıllık Gelir – Gider Özeti', y) +
          table([['Ay'], ['Gelir', 1], ['Gider', 1], ['Net', 1]], ms.map((m) => [S.monthName(m.p), money(m.gelir), money(m.gider), money(m.net)]).concat([['<b>Toplam</b>', '<b>' + money(tg) + '</b>', '<b>' + money(tx) + '</b>', '<b>' + money(tg - tx) + '</b>']])) +
          '<h3>Gider kategorileri</h3>' + catBars(cx) + '<h3>Gelir kategorileri</h3>' + catBars(cg),
      };
    }
    if (id === 'aidat') {
      const y = ui.repYear, months = S.yearMonths(y), paid = S.paidSet();
      const rows = S.flats().map((f) => {
        const start = S.flatStart(f);
        const cs = months.map((p) => (f.noDues || p < start ? '·' : paid.has(f.id + '|' + p) ? 'Ö' : S.isOverdue(p) ? 'B' : '–'));
        const late = S.flatLate(f, paid);
        const pv = months.map((p, i) => (cs[i] === 'B' ? S.residentFor(f, p) : null));
        const pg = []; late.forEach((p) => { const rr = S.residentFor(f, p); if (!rr) return; let g = pg.find((x) => x.r === rr); if (!g) pg.push(g = { r: rr, n: 0 }); g.n++; });
        const note = pg.length ? pg.map((g) => esc(g.r.name || 'Önceki sakin') + ' (' + prevKind(g.r) + '): ' + g.n + ' ay (' + money(g.n * dues) + ')').join(' · ') + ' · Şimdiki: ' + (late.length - pg.reduce((a, g) => a + g.n, 0)) + ' ay' : '';
        return { f, cs, late, pv, note };
      });
      const lateY = rows.filter((r) => r.cs.includes('B'));
      return {
        file: 'aidat-durum-' + y,
        csv: [['Daire', 'Sakin'].concat(months.map(S.monthShort), ['Güncel borç'])].concat(rows.map((r) => [r.f.no, who(r.f)].concat(r.cs.map((c, i) => (r.pv[i] ? 'B (' + prevTag(r.pv[i]).toLowerCase() + ': ' + (r.pv[i].name || 'isimsiz') + ')' : c)), [numCsv(r.late.length * dues)]))),
        html: paperHead('Aidat Durum Raporu', y) +
          table([['Daire'], ['Sakin']].concat(months.map((p) => [S.monthShort(p)]), [['Borç', 1]]), rows.map((r) => [esc(r.f.no), esc(who(r.f) || '—') + (r.note ? '<small class="pnote">' + r.note + '</small>' : '')].concat(r.cs.map((c, i) => (c === 'B' ? '<b class="due' + (r.pv[i] ? ' pv' : '') + '"' + (r.pv[i] ? ' title="' + prevTag(r.pv[i]) + ': ' + esc(r.pv[i].name || '') + '"' : '') + '>B</b>' : c)), [r.late.length ? money(r.late.length * dues) : '—'])), 'tight') +
          '<p class="muted">Ö: ödendi · B: borç (vadesi geçmiş) · ' + (rows.some((r) => r.note) ? '<b class="due pv">B</b>: önceki sakin / ev sahibinin borcu · ' : '') + '–: vadesi gelmedi · ·: takip dışı</p>',
      };
    }
    if (id === 'katki') {
      const ts = S.shareTasks();
      if (!ts.length) return { file: 'katki-payi', csv: null, html: paperHead('Katkı Payı Raporu', S.monthLabel(cur)) + '<p class="muted">Katkı payı toplanan bir iş yok.</p>' };
      const sums = ts.map((t) => ({ t, s: S.shareSummary(t) }));
      const tt = sums.reduce((x, r) => x + r.s.target, 0), tc = sums.reduce((x, r) => x + r.s.collected, 0);
      const csv = [['İş', 'Daire', 'Sakin / borçlu', 'Tutar', 'Ödenen', 'Kalan', 'Durum']];
      let html = paperHead('Katkı Payı Raporu', S.monthLabel(cur)) + sumBoxes([['Hedef', money(tt)], ['Toplanan', money(tc)], ['Kalan', money(tt - tc)]]) +
        table([['İş'], ['Son ödeme'], ['Daire × tutar', 1], ['Toplanan', 1], ['Kalan', 1]], sums.map((r) => [esc(r.t.title), r.t.share.due ? fmtDate(r.t.share.due) : '—', r.s.n + ' × ' + money(r.t.share.amount), money(r.s.collected), money(r.s.target - r.s.collected)]));
      sums.forEach((r) => {
        const rows = S.shareFlats(r.t).map((f) => {
          const st = S.shareState(r.t, f), h = S.residentForDate(f, S.shareDate(r.t)), who2 = h ? (h.name || 'İsimsiz') + ' (' + prevKind(h) + ')' : who(f) || '—';
          csv.push([r.t.title, f.no, who2, numCsv(st.amount), numCsv(st.paid), numCsv(st.rest), shStateTxt(st).replace(/<[^>]+>/g, '')]);
          return [esc(f.no), esc(who2) + (h ? '<small class="pnote">Önceki ' + prevKind(h) + ' · şimdiki: ' + esc(who(f) || '—') + '</small>' : ''), money(st.amount), money(st.paid), money(st.rest), shStateTxt(st)];
        });
        html += '<h3>' + esc(r.t.title) + '</h3>' + table([['Daire'], ['Sakin / borçlu'], ['Tutar', 1], ['Ödenen', 1], ['Kalan', 1], ['Durum']], rows, 'tight');
      });
      return { file: 'katki-payi-raporu', csv, html };
    }
    if (id === 'ekstre') {
      const f = S.flatById(ui.repFlat);
      if (!f) return { file: 'ekstre', csv: null, html: '<p class="muted">Önce daire ekleyin.</p>' };
      const paid = S.paidSet(), txs = S.txs();
      const periods = S.monthsBetween(S.flatStart(f), cur).reverse();
      let tp = 0, tl = 0;
      const pgs = [];
      const rows = periods.map((p) => {
        const t = txs.find((x) => x.type === 'gelir' && x.category === 'Aidat' && x.flatId === f.id && x.period === p);
        if (t) { tp += Number(t.amount); return [S.monthLabel(p), 'Ödendi', fmtDate(t.date), money(t.amount)]; }
        if (f.noDues) return null;
        if (S.isOverdue(p)) {
          tl += dues; const pr = S.residentFor(f, p);
          if (pr) { let g = pgs.find((x) => x.r === pr); if (!g) pgs.push(g = { r: pr, n: 0 }); g.n++; }
          return [S.monthLabel(p), '<b class="due">Borç</b>' + (pr ? '<span class="ptag">' + prevTag(pr) + ': ' + esc(pr.name || 'isimsiz') + '</span>' : ''), '—', money(dues)];
        }
        return [S.monthLabel(p), 'Vadesi gelmedi', '—', money(dues)];
      }).filter(Boolean);
      const kt = S.shareTasks().filter((t) => S.shareFlats(t).indexOf(f) >= 0 || S.shareFlats(t).some((x) => x.id === f.id));
      let kPaid = 0, kRest = 0;
      const kRows = kt.map((t) => {
        const st = S.shareState(t, f), h = S.residentForDate(f, S.shareDate(t)), pays = S.sharePayments(t, f.id);
        kPaid += st.paid; if (st.rest > 0 && (st.overdue || h)) kRest += st.rest;
        return [esc(t.title) + (h ? '<span class="ptag">' + prevTag(h) + ': ' + esc(h.name || 'isimsiz') + '</span>' : ''), shStateTxt(st), pays.length ? pays.map((x) => fmtDate(x.date)).join(', ') : '—', money(st.amount), money(st.paid), money(st.rest)];
      });
      const katHtml = kRows.length ? '<h3>Katkı payları</h3>' + table([['İş'], ['Durum'], ['Ödeme tarihi'], ['Tutar', 1], ['Ödenen', 1], ['Kalan', 1]], kRows) : '';
      const katCsv = kRows.length ? [[], ['Katkı payı', 'Durum', 'Ödeme tarihi', 'Tutar', 'Ödenen', 'Kalan']].concat(kRows.map((r) => r.map((c) => String(c).replace(/<[^>]+>/g, '')))) : [];
      return {
        file: 'ekstre-daire-' + f.no,
        csv: [['Dönem', 'Durum', 'Ödeme tarihi', 'Tutar']].concat(rows.map((r) => r.map((c) => String(c).replace(/<[^>]+>/g, ''))), katCsv),
        html: paperHead('Daire Hesap Ekstresi', 'Daire ' + f.no + (who(f) ? ' · ' + who(f) : '')) + sumBoxes([['Aidat ödenen', money(tp)], ['Aidat borcu', money(tl)]].concat(kRows.length ? [['Katkı payı ödenen', money(kPaid)], ['Katkı payı kalan', money(kRest)]] : []).concat(pgs.length ? pgs.map((g) => [esc(g.r.name || 'Önceki sakin') + ' (' + prevTag(g.r).toLowerCase() + ')', money(g.n * dues)]).concat([[esc(who(f) || 'Şimdiki sakin') + ' (şimdiki)', money(tl - pgs.reduce((a, g) => a + g.n * dues, 0))]]) : [])) + '<h3>Aidat</h3>' + (f.noDues ? '<p class="muted">Bu daire aidattan muaftır; borç hesaplanmaz.</p>' : '') + (rows.length ? table([['Dönem'], ['Durum'], ['Ödeme tarihi'], ['Tutar', 1]], rows) : '') + katHtml,
      };
    }
    const fl = S.flats();
    return {
      file: 'sakin-listesi',
      csv: [['Daire', 'Sakin', 'Statü', 'Telefon', 'Plaka', 'Acil durum kişisi', 'Acil durum telefonu']].concat(fl.map((f) => [f.no, who(f), f.name ? f.role : 'Ev sahibi', whoPhone(f), f.plate, f.emergencyName, f.emergencyPhone])),
      html: paperHead('Sakin ve Araç Listesi', S.monthLabel(cur)) + table([['Daire'], ['Adı, Soyadı'], ['Statü'], ['Telefon'], ['Araç plakası'], ['Acil durum kişisi']], fl.map((f) => [esc(f.no), esc(who(f) || '—'), esc(f.name ? f.role : 'Ev sahibi'), esc(whoPhone(f)), esc(f.plate), esc((f.emergencyName || '') + (f.emergencyPhone ? ' · ' + f.emergencyPhone : ''))]), 'tight left'),
    };
  }
  function viewRaporlar() {
    const rep = buildReport();
    currentCsv = rep;
    const id = ui.report;
    let ctl = '';
    if (id === 'aylik') {
      const months = Array.from(new Set(S.txs().map((t) => t.date.slice(0, 7)).concat([S.curYm()]))).sort().reverse();
      ctl = '<select aria-label="Dönem" data-change="rep-month">' + opts(months.map((m) => [m, S.monthLabel(m)]), ui.repMonth) + '</select>';
    } else if (id === 'yillik' || id === 'aidat') {
      ctl = '<select aria-label="Yıl" data-change="rep-year">' + opts(yearsList().map((v) => [v, v]), ui.repYear) + '</select>';
    } else if (id === 'ekstre') {
      ctl = '<select aria-label="Daire" data-change="rep-flat">' + opts(S.flats().map((f) => [f.id, 'Daire ' + f.no + (who(f) ? ' · ' + who(f) : '')]), ui.repFlat) + '</select>';
    }
    return head('Raporlar', 'Raporu Excel, PDF veya resim olarak kaydedin', '<div class="savewrap"><button class="btn primary" data-act="rep-save" aria-haspopup="menu" aria-expanded="' + (ui.repMenu ? 'true' : 'false') + '">Kaydet ▾</button>' + (ui.repMenu ? '<div class="savemenu" role="menu"><button role="menuitem" data-act="rep-csv">Excel (.csv)</button><button role="menuitem" data-act="rep-pdf">PDF</button><button role="menuitem" data-act="rep-img">Resim (.png)</button></div>' : '') + '</div>') +
      '<div class="repcol"><section class="replist no-print"><div class="reprow"><label class="f">Rapor seç<select aria-label="Rapor seç" id="rep-sel" data-change="rep-pick">' + REPORTS.map((r) => '<option value="' + r[0] + '"' + (r[0] === id ? ' selected' : '') + '>' + r[1] + '</option>').join('') + '</select></label>' + (ctl ? '<label class="f">' + ({ aylik: 'Ay', yillik: 'Yıl', aidat: 'Yıl', ekstre: 'Daire' }[id] || '') + ctl + '</label>' : '') + '</div><p class="muted">' + esc((REPORTS.find((r) => r[0] === id) || [])[2] || '') + '</p></section>' +
      '<section class="paper grow2">' + rep.html + '</section></div>';
  }

  /* ---------- Ayarlar ---------- */
  const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = () => !!navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  function driveCard() {
    const di = D.state(), ls = S.meta().lastSync;
    if (!di.configured) return '<p class="hint">Google Drive henüz yapılandırılmamış (config.js içine Client ID yazılmamış). Veriler şimdilik yalnızca bu cihazda saklanıyor.</p>';
    if (!di.email) return '<p class="hint">Verileriniz Drive\'da uygulamaya özel gizli bir klasörde tutulur. Uygulama Drive\'daki diğer dosyalarınıza erişmez.</p><div class="actions"><button class="btn primary" data-act="drive-connect">Google Drive\'a bağlan</button></div>';
    const d = ls ? new Date(ls) : null;
    return '<div class="okbox"><span class="dot"></span><div><b>Bağlı · ' + esc(di.email) + '</b><br><small>' + (d ? 'Son eşitleme: ' + fmtDate(S.isoDate(d)) + ' ' + S.pad(d.getHours()) + ':' + S.pad(d.getMinutes()) : 'Henüz eşitlenmedi') + (di.tokenValid ? '' : ' · oturum yenilemek için “Şimdi eşitle”') + '</small></div></div>' +
      '<p class="hint">Veriler Drive\'daki gizli klasörde durur, diğer dosyalarınıza erişilmez. İnternet yokken çalışır, bağlanınca eşitlenir.</p>' +
      '<div class="actions"><button class="btn primary" data-act="drive-sync">Şimdi eşitle</button><button class="btn ghost" data-act="drive-switch">Hesabı değiştir</button><button class="btn ghost" data-act="drive-disconnect">Bağlantıyı kes</button></div>';
  }
  function installCard() {
    if (isStandalone()) return '<p class="hint">Uygulama bu cihazda yüklü olarak çalışıyor.</p>';
    if (isIos()) return '<p class="hint">iPhone / iPad: Safari\'de bu sayfayı açın, <b>Paylaş</b> düğmesine dokunun, <b>Ana Ekrana Ekle</b>\'yi seçin. Uygulama ana ekranınızda kendi simgesiyle açılır.</p>';
    return '<p class="hint">Bilgisayarda Chrome / Edge adres çubuğundaki “Yükle” simgesinden, Android\'de tarayıcı menüsündeki “Ana ekrana ekle” seçeneğinden yükleyebilirsiniz.</p>' + (deferredInstall ? '<div class="actions"><button class="btn primary" data-act="install">Uygulamayı yükle</button></div>' : '');
  }
  const PERM_LABELS = [['aidat', 'Aidat durumu'], ['katki', 'Katkı payı'], ['isler', 'İşler'], ['rehber', 'Daire rehberi'], ['ozet', 'Genel durum (tüm daireler)'], ['bildir', 'Ödeme bildirimi ve talep gönderme']];
  const ROLE_PERMS = { 'Sakin': { aidat: true, katki: true, isler: true, rehber: true, bildir: true }, 'Denetçi': { aidat: true, katki: true, isler: true, rehber: true, ozet: true, bildir: false } };
  const cfgSrvId = () => (window.APP_CONFIG || {}).SRV_ID || '';
  const residentUrl = () => { const id = APT.sakin.idFromUrl(srvCfg().url); return location.origin + location.pathname.replace(/[^/]*$/, '') + '#/sakin' + (id && id !== cfgSrvId() ? '/' + id : ''); };
  /* ---------- sunucu (sakin girişi, bildirimler, talepler) ---------- */
  const SRV_VER = 7;
  const srv = { list: null, err: '', sig: '', timer: null, at: 0 };
  const srvCfg = () => { const s = S.get().settings; return { url: s.srvUrl || '', key: s.srvKey || '', on: !!(s.srvUrl && s.srvKey) }; };
  const srvCall = (action, extra) => { const c = srvCfg(); return APT.sakin.call(c.url, Object.assign({ action, key: c.key }, extra || {})); };
  const unorm = (x) => APT.sakin.norm(x);
  const isActive = (u) => u.active !== false;
  const stampMs = (ms) => { if (!ms) return ''; const d = new Date(ms); return fmtDate(S.isoDate(d)) + ' ' + S.pad(d.getHours()) + ':' + S.pad(d.getMinutes()); };
  const stampIso = (t) => stampMs(Date.parse(t));
  function pendingCount() {
    const L = srv.list; if (!L || !srvCfg().on) return 0;
    return L.claims.filter((c) => c.status === 'bekliyor').length + L.reqs.filter((q) => q.status === 'alindi').length;
  }
  const pendBar = () => { const n = pendingCount(); return n ? '<a class="pendbar" href="#/bekleyenler"><span>' + n + ' bekleyen bildirim / talep var</span><span>Görüntüle ›</span></a>' : ''; };
  const userFlatIds = (u) => (u.flatIds && u.flatIds.length ? u.flatIds : [u.flatId]).filter(Boolean);
  const userFlats = (u) => userFlatIds(u).map((id) => S.flatById(id)).filter((f) => f && !f.del);
  const ownedBy = (u) => S.flats().filter((f) => f.ownerUser === u.id && f.role === 'Kiracı' && f.name && userFlatIds(u).indexOf(f.id) < 0);
  const flatsSig = (u) => userFlats(u).map((f) => who(f) || '').join('|');
  function userFlatLabel(name, fid) {
    const u = S.users().find((x) => unorm(x.username) === name); if (!u) return '@' + name;
    const fl = userFlats(u).concat(ownedBy(u)), f = (fid && fl.find((x) => x.id === fid)) || (fl.length > 1 ? null : fl[0]);
    if (f) return 'Daire ' + f.no + (who(f) ? ' · ' + who(f) : '');
    return fl.length ? 'Daire ' + fl.map((x) => x.no).join(' + ') : '@' + name;
  }
  const announceList = () => { const st = S.get().settings; return Array.isArray(st.announces) ? st.announces : (st.announce && st.announce.text ? [{ id: 'a0', text: st.announce.text, at: st.announce.at || '', until: '' }] : []); };
  const saveAnnounces = (l) => S.updateSettings({ announces: l, announce: null });
  const annExpired = (a) => !!a.until && a.until < S.isoDate(S.clock.today());
  async function srvPush(force) {
    const c = srvCfg(); if (!c.on || !S.users().length) return false;
    const st = S.get().settings, sent = [];
    const users = S.users().map((u) => { const f = userFlats(u)[0] || ownedBy(u)[0] || S.flatById(u.flatId); if (u.pv) sent.push([u.id, u.pv]); return { username: unorm(u.username), pv: u.pv || undefined, off: !isActive(u), flat: { no: f ? f.no : '', name: f ? who(f) || '' : '' }, flats: userFlats(u).concat(ownedBy(u)).map((x) => ({ id: x.id, no: x.no, name: who(x) || '' })) }; });
    const blocks = {}; S.users().forEach((u) => { if (isActive(u)) blocks[unorm(u.username)] = APT.sakin.blockFor(u); });
    const body = { users, blocks, announces: announceList().filter((a) => !annExpired(a)), appUrl: location.origin + location.pathname, apt: st.apartmentName || '' };
    const sig = JSON.stringify(body);
    if (!force && sig === srv.sig) return true;
    const r = await srvCall('a_push', body);
    if (r.ok) {
      srv.sig = sig; srv.err = '';
      sent.forEach((x) => { const u = S.userById(x[0]); if (u && u.pv === x[1]) S.updateUser(u.id, { pv: '' }); });
    } else srv.err = r.error === 'auth' ? 'Sunucu anahtarı uyuşmuyor' : 'Sunucuya ulaşılamadı';
    srv.lastPush = r;
    return r.ok;
  }
  function srvSchedule() { if (!srvCfg().on) return; clearTimeout(srv.timer); srv.timer = setTimeout(() => { srvPush(false); }, 2500); }
  function softRender() {
    const r = route();
    if (r !== 'bekleyenler' && !(r === 'ayarlar' && (ui.ayarTab === 'kullanicilar' || ui.ayarTab === 'veri')) && r !== 'ozet') return;
    if ($('#modal-root').firstChild) return;
    const el = document.activeElement; if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    render();
  }
  async function srvRefresh() {
    if (!srvCfg().on) { srv.list = null; return; }
    const r = await srvCall('a_list');
    if (!r.ok) srv.err = r.error === 'auth' ? 'Sunucu anahtarı uyuşmuyor' : 'Sunucuya ulaşılamadı';
    else {
      srv.list = r; srv.err = ''; srv.at = Date.now();
      for (const q of r.reqs) {
        if (q.taskId && q.status === 'islemde') { const t = S.taskById(q.taskId); if (t && t.status === 'done') { await srvCall('a_req', { id: q.id, status: 'cozuldu' }); q.status = 'cozuldu'; } }
      }
    }
    renderChrome(); softRender();
  }
  const srvErrText = (r) => {
    const e = r && r.error;
    if (e === 'auth') return 'Sunucu anahtarı uyuşmuyor. Kodu bu penceredeki “Kodu kopyala” ile alıp betiğe yapıştırın ve yeniden dağıtın.';
    if (e === 'timeout') return 'Sunucu 30 saniyede yanıt vermedi. Biraz sonra tekrar deneyin.';
    if (e === 'parse') return 'Adres bir sunucu yanıtı vermedi (Google giriş sayfası dönüyor olabilir). Dağıtımda “Erişimi olan” ayarının Herkes olduğunu ve kodun yeni sürüm olarak dağıtıldığını kontrol edin.';
    if (e === 'server') return 'Sunucu hata verdi' + (r.msg ? ': ' + r.msg : '') + '. Betiğin izinlerini (Drive ve e-posta) onayladığınızdan emin olun.';
    if (e === 'net') return 'Sunucuya ulaşılamadı. Adres hatalı olabilir, dağıtımda “Erişimi olan” Herkes seçili olmayabilir ya da internet bağlantınız yok.';
    return 'Bağlantı kurulamadı' + (e ? ' (' + e + ')' : '') + '.';
  };
  const srvClaim = (id) => ((srv.list && srv.list.claims) || []).find((c) => c.id === id);
  const srvReq = (id) => ((srv.list && srv.list.reqs) || []).find((q) => q.id === id);
  const REQ_ST = { alindi: 'Alındı', islemde: 'İşlemde', cozuldu: 'Çözüldü', red: 'Reddedildi' };

  function annCard() {
    const l = announceList();
    const rows = l.map((a) => '<div class="lrow static"><span class="who"><b>' + esc(a.text) + (annExpired(a) ? ' <span class="chip warn" style="margin-left:6px">Süresi doldu</span>' : '') + '</b><small>' + (a.at ? esc(fmtDate(a.at)) + ' · ' : '') + (a.until ? 'Bitiş: ' + esc(fmtDate(a.until)) : 'Kaldırılana kadar') + '</small></span><span class="actions"><button type="button" class="btn ghost" data-act="announce-edit" data-id="' + esc(a.id) + '">Düzenle</button><button type="button" class="btn ghost danger" data-act="announce-del" data-id="' + esc(a.id) + '">Sil</button></span></div>').join('');
    return '<section class="card"><div class="card-h"><b>Duyurular (' + l.filter((a) => !annExpired(a)).length + ')</b><button type="button" class="btn primary" data-act="announce-new">+ Duyuru ekle</button></div>' + (rows || '<p class="empty">Yayında duyuru yok. Sakinlerin ekranında görünmesini istediğiniz bir not ekleyin.</p>') + '</section>';
  }
  function annForm(a) {
    return '<form data-form="announce" data-id="' + (a ? esc(a.id) : '') + '"><h2>' + (a ? 'Duyuruyu düzenle' : 'Duyuru ekle') + '</h2>' +
      '<label class="f">Sakinlere görünen duyuru<textarea name="text" rows="4" maxlength="600" required>' + esc(a ? a.text : '') + '</textarea></label>' +
      '<label class="f">Bitiş tarihi (isteğe bağlı)<input type="date" name="until" value="' + esc(a ? a.until || '' : '') + '"></label>' +
      '<p class="hint">Tarih boş bırakılırsa duyuru siz kaldırana kadar görünür. Tarih verirseniz o günün sonunda kendiliğinden kalkar.</p>' +
      '<div class="actions"><span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Vazgeç</button><button class="btn primary">Yayınla</button></div></form>';
  }  /* ---------- Bina notları ---------- */
  const notesList = () => { const l = (S.get().settings || {}).notes; return Array.isArray(l) ? l : []; };
  const noteSorted = () => notesList().slice().sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || (Number(b.u) || 0) - (Number(a.u) || 0));
  const noteStamp = (ms) => { if (!ms) return ''; const d = new Date(Number(ms)); return fmtDate(S.isoDate(d)); };
  function noteListHtml() {
    const q = String(ui.noteQ || '').trim().toLocaleLowerCase('tr'), f = ui.noteF || 'all';
    const l = noteSorted().filter((n) => f === 'all' || (f === 'pin' && n.pin) || (f === 'share' && n.share)).filter((n) => !q || (n.title + ' ' + n.text).toLocaleLowerCase('tr').indexOf(q) >= 0);
    if (!l.length) return '<p class="empty">' + (notesList().length ? 'Bu süzgeçle eşleşen not yok.' : 'Henüz not yok. “+ Not ekle” ile başlayın; örneğin asansör firması, sigorta poliçesi, kazan bakımı.') + '</p>';
    return l.map((n) => '<button type="button" class="note" data-act="note-edit" data-id="' + esc(n.id) + '"><span class="nh">' + (n.pin ? '<span class="pin" title="Sabit">📌</span>' : '') + '<b>' + esc(n.title) + '</b><span class="sp"></span><span class="tg' + (n.share ? ' s' : '') + '">' + (n.share ? 'Sakinlere açık' : 'Yalnızca yönetici') + '</span></span>' +
      (n.text ? '<span class="nt">' + esc(n.text) + '</span>' : '') + '<span class="nd">Düzenlendi ' + esc(noteStamp(n.u)) + '</span></button>').join('');
  }
  function viewNotlar() {
    const all = notesList(), f = ui.noteF || 'all';
    const chips = [['all', 'Tümü · ' + all.length], ['pin', 'Sabitlenen · ' + all.filter((n) => n.pin).length], ['share', 'Sakinlere açık · ' + all.filter((n) => n.share).length]];
    return head('Bina notları', 'Genel bina bilgileri ve hatırlatmalar', '<button class="btn primary" data-act="note-new">+ Not ekle</button>') +
      '<section class="card"><div class="toolbar"><input type="search" id="note-q" aria-label="Notlarda ara" placeholder="Notlarda ara…" value="' + esc(ui.noteQ || '') + '"></div>' +
      '<div class="nchips" role="group" aria-label="Süzgeç">' + chips.map((c) => '<button type="button" class="nchip' + (f === c[0] ? ' on' : '') + '" data-act="note-f" data-v="' + c[0] + '" aria-pressed="' + (f === c[0]) + '">' + esc(c[1]) + '</button>').join('') + '</div>' +
      '<div id="note-list" class="notes">' + noteListHtml() + '</div></section>';
  }
  function noteForm(n) {
    return '<form data-form="note" data-id="' + (n ? esc(n.id) : '') + '"><h2>' + (n ? 'Notu düzenle' : 'Not ekle') + '</h2>' +
      '<label class="f">Başlık<input name="title" maxlength="80" required value="' + esc(n ? n.title : '') + '"></label>' +
      '<label class="f">Not<textarea name="text" rows="7" maxlength="2000">' + esc(n ? n.text : '') + '</textarea></label>' +
      '<label class="chk"><input type="checkbox" name="pin"' + (n && n.pin ? ' checked' : '') + '> Başa sabitle</label>' +
      '<label class="chk"><input type="checkbox" name="share"' + (n && n.share ? ' checked' : '') + '> Sakinler de görsün <small class="muted">(sakin ekranında Daha fazla › Bina notları)</small></label>' +
      '<p class="hint">Varsayılan olarak notları yalnızca siz görürsünüz. “Sakinler de görsün” işaretli notlar sakinlerde salt okunur görünür; en fazla 20 not paylaşılabilir.</p>' +
      '<div class="actions">' + (n ? '<button type="button" class="btn ghost danger" data-act="note-del" data-id="' + esc(n.id) + '">Sil</button>' : '') + '<span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Vazgeç</button><button class="btn primary">Kaydet</button></div></form>';
  }
  function viewBekleyenler() {
    const cfg = srvCfg(), L = srv.list;
    const hd = head('Bekleyenler', 'Sakinlerin ödeme bildirimleri ve talepleri', '<button class="btn ghost" data-act="srv-refresh">Yenile</button>');
    if (!cfg.on) return hd + '<section class="card"><p class="empty">Sunucu bağlı değil. Ayarlar → Veri bölümünden sunucuyu kurun.</p></section>';
    if (!L) return hd + '<section class="card"><p class="empty">' + esc(srv.err || 'Yükleniyor…') + '</p></section>';
    const cl = L.claims.slice().reverse(), rq = L.reqs.slice().reverse();
    const pend = cl.filter((c) => c.status === 'bekliyor'), open = rq.filter((q) => q.status === 'alindi' || q.status === 'islemde');
    const pr = pend.map((c) => '<div class="lrow static"><span class="who"><b>' + esc(userFlatLabel(c.user, c.fid)) + ' · ' + esc(c.label) + '</b><small>' + money(c.amount) + ' · ' + esc(stampMs(c.at)) + (c.note ? ' · Not: ' + esc(c.note) : '') + '</small></span><span class="actions"><button type="button" class="btn primary" data-act="claim-ok" data-id="' + c.id + '">Onayla</button><button type="button" class="btn ghost danger" data-act="claim-red" data-id="' + c.id + '">Reddet</button></span></div>').join('');
    const rr = open.map((q) => '<div class="lrow static"><span class="who"><b>' + esc(userFlatLabel(q.user, q.fid)) + ' · ' + esc(q.title) + '</b><small>' + esc(stampMs(q.at)) + ' · ' + esc(REQ_ST[q.status] || q.status) + (q.text ? ' · ' + esc(q.text) : '') + (q.note ? ' · Not: ' + esc(q.note) : '') + '</small></span><span class="actions"><button type="button" class="btn ghost" data-act="req-open" data-id="' + q.id + '">Yönet</button></span></div>').join('');
    const hist = cl.filter((c) => c.status !== 'bekliyor').slice(0, 6).map((c) => '<div class="lrow static"><span class="who"><b>' + esc(userFlatLabel(c.user, c.fid)) + ' · ' + esc(c.label) + '</b><small>' + money(c.amount) + ' · ' + (c.status === 'onay' ? 'Onaylandı' : 'Reddedildi' + (c.reason ? ': ' + esc(c.reason) : '')) + ' · ' + esc(stampMs(c.decidedAt || c.at)) + '</small></span></div>').join('') +
      rq.filter((q) => q.status === 'cozuldu' || q.status === 'red').slice(0, 6).map((q) => '<div class="lrow static"><span class="who"><b>' + esc(userFlatLabel(q.user, q.fid)) + ' · ' + esc(q.title) + '</b><small>' + esc(REQ_ST[q.status]) + ' · ' + esc(stampMs(q.upd || q.at)) + '</small></span></div>').join('');
    return hd + (srv.err ? '<p class="hint warn">' + esc(srv.err) + '</p>' : '') +
      '<section class="card"><div class="card-h"><b>Ödeme bildirimleri (' + pend.length + ')</b></div>' + (pr || '<p class="empty">Onay bekleyen ödeme bildirimi yok.</p>') + '</section>' +
      '<section class="card"><div class="card-h"><b>Talepler (' + open.length + ')</b></div>' + (rr || '<p class="empty">Açık talep yok.</p>') + '</section>' +
      (hist ? '<section class="card"><div class="card-h"><b>Son işlemler</b></div>' + hist + '</section>' : '');
  }

  function srvCard() {
    const cfg = srvCfg(), L = srv.list;
    const stChip = !cfg.on ? '<span class="chip">Kurulmadı</span>' : srv.err ? '<span class="chip warn">' + esc(srv.err) + '</span>' : L ? (L.ver < SRV_VER ? '<span class="chip warn">Betik güncel değil</span>' : '<span class="chip ok">Bağlı</span>') : '<span class="chip">Kontrol ediliyor…</span>';
    return '<section class="card"><div class="card-h"><b>Sunucu</b>' + stChip + '</div>' +
      (cfg.on ? '<p class="hint">Veriler değiştikçe sunucuya kendiliğinden gönderilir.' + (srv.at ? ' Son kontrol: ' + esc(stampMs(srv.at)) + '.' : '') + '</p>' + (L && L.ver < SRV_VER ? '<p class="hint warn">Sunucu betiğinin yeni sürümü var: “Sunucu ayarları”ndan kodu yeniden kopyalayıp betiğe yapıştırın ve yeni sürüm olarak dağıtın.</p>' : '')
        : '<p class="hint">Sakin girişi, şifre değiştirme, ödeme bildirimi ve talepler için ücretsiz bir Google Apps Script sunucusu gerekir. Kurulum yaklaşık 5 dakika sürer ve yalnızca bir kez yapılır.</p>') +
      '<div class="actions"><button type="button" class="btn primary" data-act="srv-setup">' + (cfg.on ? 'Sunucu ayarları' : 'Sunucuyu kur') + '</button>' + (cfg.on ? '<button type="button" class="btn ghost" data-act="srv-sync">Şimdi eşitle</button>' : '') + '</div></section>';
  }
  function usersTab() {
    const us = S.users(), cfg = srvCfg(), L = srv.list, um = (L && L.users) || {};
    const nk = (x) => { const n = parseFloat(String(x).replace(',', '.')); return isNaN(n) ? Infinity : n; };
    const unitsOf = (u) => userFlats(u).map((f) => ({ f, nm: who(f) || '', own: false })).concat(ownedBy(u).map((f) => ({ f, nm: f.ownerName || '', own: true })));
    const rank = (u) => { const un = unitsOf(u); return un.length ? Math.min.apply(null, un.map((x) => nk(x.f.no))) : Infinity; };
    const sorted = us.map((u) => ({ u, k: rank(u), o: unitsOf(u).some((x) => x.own) ? 1 : 0 })).sort((x, y) => (x.k - y.k) || (x.o - y.o) || String(x.u.username).localeCompare(String(y.u.username), 'tr')).map((x) => x.u);
    const rows = sorted.map((u) => {
      const un = unitsOf(u), fl = userFlats(u), m = um[unorm(u.username)];
      const noTxt = un.length ? un.map((x) => x.f.no).join(' + ') : '?';
      const nmTxt = un.map((x) => x.nm).filter((n, i, arr) => n && arr.indexOf(n) === i).join(' / ');
      const tag = '', sf = un.map((x) => (x.own ? 'Ev sahibi' : (x.f.role === 'Kiracı' ? 'Kiracı' : 'Ev sahibi'))).filter((n, i, arr) => arr.indexOf(n) === i).join(' / ') || '—';
      const warn = fl.length && u.resName !== flatsSig(u) ? '<span class="chip warn">Sakin değişmiş · şifreyi sıfırlayın</span>' : '';
      const act = isActive(u);
      let st = '';
      if (!act) st = '<span class="chip">Pasif</span>' + (u.pasifAt ? '<small>' + esc(fmtDate(u.pasifAt)) + '</small>' : '');
      else if (cfg.on && L) st = !m ? '<span class="chip warn">Sunucuya gönderilmedi</span>' : !m.hasPw ? '<span class="chip warn">Şifre atanmamış</span>' : '<span class="chip ok">Aktif</span>';
      else st = '<span class="chip ok">Aktif</span>';
      const last = act && m && m.hasPw ? (m.lastLogin ? esc(stampMs(m.lastLogin)) : '<span class="muted">Hiç girmedi</span>') + (m.pwChanged ? '<small>Şifreyi değiştirdi · ' + esc(stampMs(m.pwChanged)) + '</small>' : '') : '<span class="muted">—</span>';
      return '<tr class="' + (act ? '' : 'uoff') + '"><td class="c-no"><b>' + esc(noTxt) + '</b></td><td class="c-nm">' + esc(nmTxt || 'boş') + tag + '</td><td class="c-sf"><span class="chip ' + (sf === 'Kiracı' ? 'kr' : '') + '">' + esc(sf) + '</span></td><td class="c-un">@' + esc(u.username) + '</td><td>' + esc(u.role) + '</td><td class="c-st">' + st + warn + '</td><td class="c-ls">' + last + '</td><td class="c-mn"><span class="actions umw"><button type="button" class="umore" data-act="user-menu" data-id="' + u.id + '" aria-label="İşlemler" aria-haspopup="menu">⋯</button></span></td></tr>';
    }).join('');
    const tbl = rows ? '<div class="utw"><table class="utbl"><thead><tr><th>Daire</th><th>Sakin</th><th>Statü</th><th>Kullanıcı adı</th><th>Rol</th><th>Durum</th><th>Son giriş</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p class="empty">Henüz kullanıcı yok.</p>';
    const all = S.logs().map((l) => ({ t: l.t, text: l.text })).concat(((L && L.log) || []).map((l) => ({ t: l.t, text: l.text }))).sort((x, y) => (x.t < y.t ? 1 : -1));
    ui.logAllList = all;
    const logs = all.slice(0, 5).map((l) => '<div class="lrow static"><span class="who"><b>' + esc(l.text) + '</b><small>' + esc(stampIso(l.t)) + '</small></span></div>').join('');
    return '<section class="card"><div class="card-h"><b>Kullanıcılar</b><button type="button" class="btn primary" data-act="user-new">+ Kullanıcı ekle</button></div>' +
      (cfg.on ? '<div class="addrbar"><label class="f">Sakin giriş adresi<input id="res-url" readonly value="' + esc(residentUrl()) + '" data-act="res-sel"></label><span class="actions"><button type="button" class="btn ghost" data-act="res-copy">Kopyala</button><button type="button" class="btn ghost" data-act="res-share">Paylaş</button></span></div>' : '') +
      (cfg.on && APT.sakin.idFromUrl(cfg.url) !== cfgSrvId() ? '<p class="hint warn">Adresin kısa olması için sunucu kodunu ayar dosyasına (<b>config.js</b> → <b>SRV_ID</b>) yazın ve uygulamayı yeniden yükleyin. Kod:<br><b class="wrapurl">' + esc(APT.sakin.idFromUrl(cfg.url)) + '</b></p>' : '') +
      tbl + '</section>' +
      '<section class="card"><div class="card-h"><b>İşlem günlüğü</b>' + (all.length > 5 ? '<button type="button" class="btn ghost" data-act="log-all">Tüm günlüğü göster (' + all.length + ')</button>' : '') + '</div>' + (logs || '<p class="hint">Kayıt yok.</p>') + '</section>';
  }
  function userForm(u) {
    const isNew = !u, p = (u && u.perms) || ROLE_PERMS['Sakin'];
    const takenBy = {}; S.users().forEach((x) => { if (!u || x.id !== u.id) userFlatIds(x).forEach((id) => { takenBy[id] = 1; }); });
    const mine = u ? userFlatIds(u) : [];
    const avail = S.flats().filter((f) => !takenBy[f.id]);
    return '<form data-form="user" data-id="' + (u ? u.id : '') + '"><h2>' + (isNew ? 'Kullanıcı ekle' : 'Kullanıcıyı düzenle') + '</h2>' +
      '<div class="f"><span>Daireler <small class="muted">(birden fazla seçilebilir)</small></span>' + (avail.length ? avail.map((f) => '<label class="chk"><input type="checkbox" name="fl" value="' + f.id + '"' + (mine.indexOf(f.id) >= 0 ? ' checked' : '') + '>Daire ' + esc(f.no) + (who(f) ? ' · ' + esc(who(f)) : '') + '</label>').join('') : '<p class="hint">Kullanıcısız daire kalmadı.</p>') + '</div>' +
      '<div class="two"><label class="f">Kullanıcı adı<input name="username" required autocapitalize="off" value="' + esc(u ? u.username : '') + '"></label><label class="f">Rol<select name="role" data-change="user-role">' + Object.keys(ROLE_PERMS).map((r) => '<option' + (u && u.role === r ? ' selected' : '') + '>' + r + '</option>').join('') + '</select></label></div>' +
      (isNew ? '<label class="f">Başlangıç şifresi<input name="password" required minlength="6" value="' + esc(APT.sakin.genPassword()) + '"></label>' : '') +
      '<label class="chk"><input type="checkbox" name="active"' + (!u || isActive(u) ? ' checked' : '') + '> Hesap aktif <small class="muted">(pasifken sakin giriş yapamaz; kayıtları ve geçmişi korunur)</small></label>' +
      '<div class="f"><span>Erişebildiği bölümler</span>' + PERM_LABELS.map((x) => '<label class="chk"><input type="checkbox" name="perm_' + x[0] + '"' + (p[x[0]] ? ' checked' : '') + '>' + x[1] + '</label>').join('') + '</div>' +
      '<p class="hint">Sakin hiçbir kaydı değiştiremez. “Ödeme bildirimi ve talep gönderme” açıksa yalnızca bildirim ve talep gönderebilir; ödeme yine sizin onayınızla işlenir.</p>' +
      '<div class="actions">' + (isNew ? '' : '<button type="button" class="btn ghost danger" data-act="user-del" data-id="' + u.id + '">Sil</button>') + '<span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Vazgeç</button><button class="btn primary">Kaydet</button></div></form>';
  }
  function credsModal(title, u, pw) {
    const f = { no: userFlats(u).map((x) => x.no).join(' + ') };
    openModal('<h2>' + esc(title) + '</h2><dl class="infodl"><dt>Daire</dt><dd>' + esc(f ? f.no : '') + '</dd><dt>Kullanıcı adı</dt><dd><b>' + esc(u.username) + '</b></dd><dt>Şifre</dt><dd><b>' + esc(pw) + '</b></dd><dt>Adres</dt><dd>' + esc(residentUrl()) + '</dd></dl>' +
      '<p class="hint">Şifre bir daha gösterilmez, sakine iletin. Sunucuya birkaç saniye içinde kendiliğinden gönderilir; sakin girişten sonra şifresini kendisi değiştirebilir.</p><div class="actions"><span class="spacer"></span><button type="button" class="btn primary" data-act="modal-close">Tamam</button></div>');
  }
  const AY_TABS = [['genel', 'Genel'], ['veri', 'Veri'], ['kullanicilar', 'Kullanıcılar'], ['uygulama', 'Uygulama']];
  const APP_VERSION = '1.0.0';
  const CHANGELOG = [
    ['1.0.0', '07.12.2026', []],
  ];
  function viewAyarlar() {
    const st = S.get().settings, th = getTheme();
    const themes = [['light', 'Açık', '#FFFFFF'], ['dark', 'Koyu', '#1B2638'], ['system', 'Sistemle aynı', 'linear-gradient(90deg,#FFFFFF 50%,#1B2638 50%)']];
    const tab = AY_TABS.some((t) => t[0] === ui.ayarTab) ? ui.ayarTab : 'genel';
    const pTema = '<section class="card"><div class="card-h"><b>Tema</b></div><label class="f">Görünüm<select aria-label="Tema" id="theme-sel" data-change="theme">' + themes.map((t) => '<option value="' + t[0] + '"' + (th === t[0] ? ' selected' : '') + '>' + t[1] + '</option>').join('') + '</select></label></section>';
    const lockOn = !!(APT.lock && APT.lock.enabled());
    const lockWaits = [[0, 'Uygulamadan her çıkışta'], [30, '30 saniye sonra'], [60, '1 dakika sonra'], [300, '5 dakika sonra'], [900, '15 dakika sonra'], [1800, '30 dakika sonra'], [-1, 'Yalnızca uygulama açılırken']];
    const pLock = '<section class="card"><div class="card-h"><b>Uygulama kilidi</b></div>' + (lockOn
      ? '<p class="hint">Kilit açık: yönetici paneli her açılışta şifre sorar. Şifre yalnızca bu cihazda saklanır; sakin ekranı kilitlenmez.</p>' +
        '<label class="f">Tekrar kilitlenme<select aria-label="Tekrar kilitlenme" data-change="lock-wait">' + lockWaits.map((x) => '<option value="' + x[0] + '"' + (APT.lock.getWait() === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
        '<p class="hint">Uygulamayı arka planda bu süreden uzun bırakırsanız şifre tekrar sorulur.</p>' +
        '<div class="actions"><button type="button" class="btn ghost" data-act="lock-change">Şifreyi değiştir</button><button type="button" class="btn ghost" data-act="lock-off">Kilidi kapat</button></div>'
      : '<p class="hint">Yönetici paneli açılırken şifre sorulsun. Şifre yalnızca bu cihazda saklanır. Unutursanız, şifreyi belirlerken bağlı olan Google hesabıyla giriş yaparak kilidi kaldırabilirsiniz.</p>' +
        '<div class="actions"><button type="button" class="btn primary" data-act="lock-set">Kilit kur</button></div>') + '</section>';
    const pDrive = '<section class="card grow1"><div class="card-h"><b>Google Drive</b></div>' + driveCard() + '</section>';
    const pApt = '<section class="card grow1"><div class="card-h"><b>Apartman ve aidat</b></div><form data-form="settings">' +
      '<label class="f">Apartman adı<input name="apartmentName" value="' + esc(st.apartmentName) + '"></label>' +
      '<div class="two"><label class="f">Aylık aidat (₺)<input name="monthlyDues" inputmode="decimal" value="' + esc(String(st.monthlyDues).replace('.', ',')) + '"></label><label class="f">Son ödeme günü<input type="number" name="dueDay" min="1" max="28" value="' + esc(st.dueDay) + '"></label></div>' +
      '<div class="two"><label class="f">Aidat takip başlangıcı<input type="month" name="trackingStart" value="' + esc(st.trackingStart) + '"></label><label class="f">Açılış kasa bakiyesi (₺)<input name="openingBalance" inputmode="decimal" value="' + esc(String(st.openingBalance).replace('.', ',')) + '"></label></div>' +
      '<div class="actions"><span class="spacer"></span><button class="btn primary">Kaydet</button></div></form></section>';
    const pPay = '<section class="card"><div class="card-h"><b>Ödeme bilgileri</b></div><p class="hint">Sakinlerin aidat ekranında “Ödeme bilgileri” olarak görünür. Boş bırakırsanız sakinlere gösterilmez.</p><form data-form="payinfo">' +
      '<label class="f">Banka adı<input name="bankName" value="' + esc(st.bankName || '') + '" autocomplete="off" placeholder="Örn. Ziraat Bankası"></label>' +
      '<label class="f">Hesap sahibi<input name="ibanName" value="' + esc(st.ibanName || '') + '" autocomplete="off" placeholder="Örn. Deniz Apartmanı Yönetimi"></label>' +
      '<label class="f">IBAN<input name="iban" value="' + esc(fmtIban(st.iban || '')) + '" autocomplete="off" autocapitalize="characters" placeholder="TR00 0000 0000 0000 0000 0000 00"></label>' +
      '<div class="actions"><span class="spacer"></span><button class="btn primary">Kaydet</button></div></form></section>';
    const pDev = '<section class="card grow1"><div class="card-h"><b>Yönetimi devret</b></div><p class="hint">Yönetici değişirse tüm kayıtlar tek bir devir dosyasına aktarılır. Yeni yönetici uygulamayı açıp dosyayı yükler, veriler kendi Google Drive hesabına geçer.</p>' +
      '<div class="actions"><button class="btn primary" data-act="export">Devir dosyası oluştur</button><label class="btn ghost filebtn">Devir dosyasından yükle<input type="file" accept=".json,application/json" data-change="import" hidden></label></div></section>';
    const pBak = '<section class="card"><div class="card-h"><b>Yedek</b>' + backupChip(true) + '</div><p class="hint">Daireler, sakinler, sakin geçmişi, gelir-gider, aidat ödemeleri, işler ve ayarların tamamını tek dosya olarak indirir. Dosyayı saklayabilir ya da istatistik/inceleme için paylaşabilirsiniz.</p>' +
      '<div class="actions"><button class="btn primary" data-act="backup-dl">Yedek indir</button><label class="btn ghost filebtn">Yedekten yükle<input type="file" accept=".json,application/json" data-change="import" hidden></label></div></section>';
    const pInst = '<section class="card"><div class="card-h"><b>Uygulamayı cihaza yükle</b></div>' + installCard() + '</section>';
    const pVer = '<section class="card"><div class="card-h"><b>Sürüm ' + APP_VERSION + '</b></div><p class="hint">' + esc(CHANGELOG[0][1]) + '</p><button class="btn ghost" data-act="app-reload">Güncellemeleri denetle ve yenile</button></section>';
    const body = tab === 'veri' ? '<div class="cols top">' + pDrive + '</div>' + srvCard() + '<div class="cols top">' + pBak + pDev + '</div>'
      : tab === 'kullanicilar' ? usersTab()
      : tab === 'uygulama' ? pTema + pLock + pInst + pVer
      : '<div class="cols top">' + pApt + pPay + '</div>';
    return head('Ayarlar') +
      '<div class="tabsw no-print" role="tablist">' + AY_TABS.map((t) => '<button type="button" role="tab" class="' + (tab === t[0] ? 'on' : '') + '" data-act="ayar-tab" data-v="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>' + body;
  }

  const VIEWS = { ozet: viewOzet, daireler: viewDaireler, kasa: viewKasa, aidat: viewAidat, isler: viewIsler, notlar: viewNotlar, bekleyenler: viewBekleyenler, raporlar: viewRaporlar, ayarlar: viewAyarlar };

  /* ---------- modal ---------- */
  function openModal(html, o) {
    const root = $('#modal-root');
    root.innerHTML = '<div class="backdrop" data-act="backdrop"><div class="sheet" role="dialog" aria-modal="true">' + html + '</div></div>';
    root.dataset.locked = o && o.locked ? '1' : '';
    const first = $('input:not([type=radio]):not([type=checkbox]), select', root);
    const fine = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
    if (first && fine && !(o && o.noFocus)) setTimeout(() => { try { first.focus(); } catch (e) { /* önemsiz */ } }, 30);
  }
  const closeModal = () => { $('#modal-root').innerHTML = ''; };

  /* ---------- ilk kurulum ---------- */
  function openSetup() {
    const cy = String(S.clock.today().getFullYear());
    openModal('<form data-form="setup"><h2>Hoş geldiniz</h2><p class="sub">Apartmanınızı birkaç bilgiyle kuralım. Hepsini sonradan değiştirebilirsiniz.</p>' +
      '<label class="f">Apartman adı<input name="apartmentName" required placeholder="Örn. Güneş Apartmanı"></label>' +
      '<div class="two"><label class="f">Daire sayısı<input type="number" name="flatCount" min="1" max="200" value="12" required></label><label class="f">Aylık aidat (₺)<input name="monthlyDues" inputmode="decimal" value="1500" required></label></div>' +
      '<div class="two"><label class="f">Aidat takip başlangıcı<input type="month" name="trackingStart" value="' + cy + '-01"></label><label class="f">Açılış kasa bakiyesi (₺)<input name="openingBalance" inputmode="decimal" value="0"></label></div>' +
      '<div class="actions"><span class="spacer"></span><button class="btn primary">Kurulumu tamamla</button></div>' +
      '<hr><p class="sub">Daha önce kullandıysanız:</p><div class="actions">' + (D.configured() ? '<button type="button" class="btn ghost" data-act="drive-connect">Google Drive\'dan kayıtlarımı getir</button>' : '') +
      '<label class="btn ghost filebtn">Devir dosyasından yükle<input type="file" accept=".json,application/json" data-change="import" hidden></label></div><p class="sub" style="margin-top:12px">Daire sakini misiniz? <a href="#/sakin">Sakin girişi</a></p></form>', { locked: true, noFocus: false });
  }

  /* ---------- form işleyicileri ---------- */
  const FORMS = {
    async 'user-reset'(fd, form) {
      const u = S.userById(form.dataset.id), pw = String(fd.get('password') || ''); if (!u || pw.length < 6) return;
      const pv = await APT.sakin.verifier(u.username, pw);
      const nu = S.updateUser(u.id, { pv, resName: flatsSig(u) });
      S.addLog('Şifre sıfırlandı: @' + u.username);
      closeModal(); render(); credsModal('Şifre sıfırlandı', nu, pw);
    },
    note(fd, form) {
      const title = String(fd.get('title') || '').trim(), text = String(fd.get('text') || '').trim(), id = form.dataset.id, l = notesList().slice();
      if (!title) return toast('Başlık yazın.');
      const o = { id: id || 'n' + Date.now().toString(36), title, text, pin: !!fd.get('pin'), share: !!fd.get('share'), u: Date.now() };
      const others = l.filter((x) => x.id !== o.id);
      if (!id && l.length >= 100) return toast('En fazla 100 not olabilir.');
      if (o.share && others.filter((x) => x.share).length >= 20) return toast('En fazla 20 not sakinlere açılabilir. Önce birini kapatın.');
      others.push(o); S.updateSettings({ notes: others }); closeModal(); render(); toast('Not kaydedildi.'); srvSchedule();
    },
    announce(fd, form) {
      const text = String(fd.get('text') || '').trim(), until = String(fd.get('until') || ''), id = form.dataset.id, l = announceList().slice();
      if (!text) return;
      const at = S.isoDate(S.clock.today());
      if (id) { const a = l.find((x) => x.id === id); if (a) { a.text = text; a.until = until; } }
      else { if (l.length >= 5) { toast('En fazla 5 duyuru olabilir. Önce birini silin.'); return; } l.push({ id: 'a' + Date.now().toString(36), text, at, until }); }
      saveAnnounces(l); closeModal(); render(); toast('Duyuru yayınlandı.');
    },
    async srvurl(fd, form) {
      const st = document.getElementById('srv-status'), btn = form.querySelector('button.btn.primary');
      const say = (t, cls) => { if (st) { st.textContent = t; st.className = 'srv-status ' + (cls || ''); } };
      const url = String(fd.get('url') || '').trim(), id = APT.sakin.idFromUrl(url);
      if (!id) return say('Adres “https://script.google.com/macros/s/…/exec” biçiminde olmalı. Dağıtım sonunda çıkan “Web uygulaması URL’si”ni yapıştırın.', 'err');
      const prev = srvCfg().url;
      btn.disabled = true; btn.textContent = 'Bağlanılıyor…'; say('Sunucuya bağlanılıyor…', '');
      const reset = () => { btn.disabled = false; btn.textContent = 'Kaydet ve bağlan'; };
      try {
        S.updateSettings({ srvUrl: APT.sakin.urlFromId(id) });
        const r = await srvCall('a_list');
        if (!r.ok) { S.updateSettings({ srvUrl: prev }); say('✗ Bağlanılamadı. ' + srvErrText(r), 'err'); return reset(); }
        srv.list = r; srv.err = ''; srv.sig = '';
        say('✓ Bağlandı. Veriler sunucuya gönderiliyor…', 'ok');
        const ok = await srvPush(true); await srvRefresh();
        if (!ok) { say('✓ Bağlandı, ancak veriler gönderilemedi. ' + srvErrText(srv.lastPush), 'err'); return reset(); }
        say('✓ Bağlandı.', 'ok');
        await new Promise((res) => setTimeout(res, 700));
        closeModal(); renderChrome(); render(); toast('Sunucu bağlandı.');
      } catch (e) {
        S.updateSettings({ srvUrl: prev }); say('✗ Beklenmeyen hata: ' + (e && e.message ? e.message : e), 'err'); reset();
      }
    },
    async 'claim-ok'(fd, form) {
      const c = srvClaim(form.dataset.id); if (!c) return;
      const u = S.users().find((x) => unorm(x.username) === c.user), fl = u ? userFlats(u).concat(ownedBy(u)) : [], f = c.fid ? fl.find((x) => x.id === c.fid) : fl[0];
      if (!f) return toast('Bu kullanıcının dairesi bulunamadı.');
      const amount = S.parseAmount(fd.get('amount')), date = String(fd.get('date') || '');
      if (!(amount > 0)) return toast('Tutarı yazın.');
      if (!S.txs().some((t) => t.claimId === c.id)) {
        if (c.kind === 'aidat') {
          const dup = S.txs().some((t) => t.type === 'gelir' && t.category === 'Aidat' && t.flatId === f.id && t.period === c.ref);
          if (dup && !window.confirm('Bu dönem için ödeme zaten kayıtlı görünüyor. Bildirim yine de onaylansın mı (yeni gelir eklenmez)?')) return;
          if (!dup) S.addTx({ type: 'gelir', category: 'Aidat', flatId: f.id, period: c.ref, amount, date, description: 'Aidat · Daire ' + f.no + ' · ' + S.monthLabel(c.ref), claimId: c.id });
        } else {
          const t = S.taskById(c.ref); if (!t) return toast('İlgili iş bulunamadı.');
          S.addTx({ type: 'gelir', category: 'Katkı payı', flatId: f.id, taskId: t.id, amount, date, description: t.title + ' · Daire ' + f.no + ' katkı payı', claimId: c.id });
        }
      }
      const r = await srvCall('a_claim', { id: c.id, status: 'onay' });
      if (!r.ok) return toast('Ödeme kaydedildi ama sunucuya bildirilemedi. Biraz sonra tekrar “Onayla”ya basın.');
      c.status = 'onay'; c.decidedAt = Date.now();
      S.addLog('Ödeme onaylandı: Daire ' + f.no + ' · ' + c.label);
      closeModal(); render(); toast('Ödeme onaylandı ve kaydedildi.'); srvPush(false);
    },
    async 'claim-red'(fd, form) {
      const c = srvClaim(form.dataset.id); if (!c) return;
      const reason = String(fd.get('reason') || '').trim();
      const r = await srvCall('a_claim', { id: c.id, status: 'red', reason });
      if (!r.ok) return toast('Sunucuya ulaşılamadı.');
      c.status = 'red'; c.reason = reason; c.decidedAt = Date.now();
      S.addLog('Ödeme bildirimi reddedildi: ' + userFlatLabel(c.user, c.fid) + ' · ' + c.label);
      closeModal(); render(); toast('Bildirim reddedildi.');
    },
    async req(fd, form) {
      const q = srvReq(form.dataset.id); if (!q) return;
      const status = String(fd.get('status')), note = String(fd.get('note') || '').trim();
      const r = await srvCall('a_req', { id: q.id, status, note });
      if (!r.ok) return toast('Sunucuya ulaşılamadı.');
      q.status = status; q.note = note; q.upd = Date.now();
      closeModal(); renderChrome(); render(); toast('Talep güncellendi.');
    },
    async user(fd, form) {
      const id = form.dataset.id, old = id ? S.userById(id) : null;
      const username = String(fd.get('username') || '').trim().toLowerCase();
      if (!username) return toast('Kullanıcı adını yazın.');
      if (S.users().some((x) => x.id !== id && APT.sakin.norm(x.username) === username)) return toast('Bu kullanıcı adı kullanılıyor.');
      const perms = {}; PERM_LABELS.forEach((x) => { perms[x[0]] = fd.get('perm_' + x[0]) === 'on'; });
      const role = String(fd.get('role') || 'Sakin');
      const flatIds = fd.getAll('fl').filter((x) => S.flatById(x));
      if (old) {
        const wantActive = fd.get('active') === 'on', patch = { username, role, perms, flatIds, flatId: flatIds[0], resName: flatIds.map((x) => who(S.flatById(x)) || '').join('|') }; let npw = '';
        if (flatIds.join() !== userFlatIds(old).join()) S.addLog('Kullanıcının daireleri değişti: @' + username + ' (Daire ' + flatIds.map((x) => S.flatById(x).no).join(' + ') + ')');
        if (wantActive !== isActive(old)) { patch.active = wantActive; patch.pasifAt = wantActive ? '' : S.isoDate(S.clock.today()); S.addLog('Kullanıcı ' + (wantActive ? 'etkinleştirildi' : 'pasifleştirildi') + ': @' + username); }
        if (unorm(old.username) !== username) { npw = APT.sakin.genPassword(); patch.pv = await APT.sakin.verifier(username, npw); }
        const nu = S.updateUser(id, patch);
        S.addLog('Kullanıcı güncellendi: @' + username);
        closeModal(); render();
        if (npw) return credsModal('Kullanıcı adı değişti · yeni şifre', nu, npw);
        return toast('Kullanıcı kaydedildi.');
      }
      const flatId = flatIds[0] || '', fls = flatIds.map((x) => S.flatById(x)), pw = String(fd.get('password') || '');
      if (pw.length < 6) return toast('Şifre en az 6 karakter olmalı.');
      const pv = await APT.sakin.verifier(username, pw);
      const u = S.addUser({ flatId, flatIds, username, role, perms, resName: fls.map((x) => who(x) || '').join('|'), pv });
      S.addLog('Kullanıcı eklendi: @' + username + ' (Daire ' + fls.map((x) => x.no).join(' + ') + ')');
      closeModal(); render(); credsModal('Hesap oluşturuldu', u, pw);
    },
    setup(fd) {
      const dues = S.parseAmount(fd.get('monthlyDues'));
      if (!(dues > 0)) return toast('Aidat tutarını yazın.');
      S.setup({ apartmentName: String(fd.get('apartmentName')).trim(), flatCount: Math.max(1, Math.min(200, parseInt(fd.get('flatCount'), 10) || 1)), monthlyDues: dues, trackingStart: fd.get('trackingStart') || '', openingBalance: S.parseAmount(fd.get('openingBalance')) || 0 });
      closeModal(); render(); toast('Kurulum tamamlandı');
    },
    settings(fd) {
      const dues = S.parseAmount(fd.get('monthlyDues'));
      if (!(dues > 0)) return toast('Aidat tutarını yazın.');
      S.updateSettings({ apartmentName: String(fd.get('apartmentName')).trim(), monthlyDues: dues, dueDay: Math.max(1, Math.min(28, parseInt(fd.get('dueDay'), 10) || 5)), trackingStart: fd.get('trackingStart') || '', openingBalance: S.parseAmount(fd.get('openingBalance')) || 0 });
      render(); toast('Ayarlar kaydedildi');
    },
    payinfo(fd) {
      const iban = String(fd.get('iban') || '').replace(/\s+/g, '').toUpperCase();
      if (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return toast('IBAN geçerli görünmüyor. TR ile başlayan 26 karakterlik numarayı yazın.');
      S.updateSettings({ bankName: String(fd.get('bankName') || '').trim(), ibanName: String(fd.get('ibanName') || '').trim(), iban });
      render(); toast('Ödeme bilgileri kaydedildi.'); srvSchedule();
    },
    histadd(fd, form) {
      const f = S.flatById(form.dataset.id);
      if (!f) return;
      const name = String(fd.get('name')).trim(), to = fd.get('to');
      if (!name || !to) return toast('Ad ve çıkış tarihini yazın.');
      undoPush(f.id, 'Daire ' + f.no + ' önceki kişi ekleme');
      const hist = (f.history || []).concat([{ name, role: fd.get('role'), phone: String(fd.get('phone')).trim(), plate: '', from: fd.get('from') || '', to, debt: 0 }]);
      hist.sort((a, b) => String(a.to || '9999').localeCompare(String(b.to || '9999')));
      S.updateFlat(f.id, { history: hist });
      render(); openModal(flatForm(S.flatById(f.id))); toast('Geçmişe eklendi', ['Geri al', 'flat-undo']);
    },
    flatmove(fd, form) {
      const f = S.flatById(form.dataset.id);
      if (!f) return;
      const st = fd.get('role'), empty = st === 'Ev boş';
      const name = String(fd.get('name') || '').trim();
      if (!empty && !name) return toast('Yeni sakinin adını yazın.');
      const dues = Number(S.get().settings.monthlyDues) || 0;
      const debt = f.noDues ? 0 : S.flatLate(f, S.paidSet()).length * dues;
      const hist = (f.history || []).slice();
      if (f.name || f.phone) hist.push({ name: f.name || '', role: f.role || '', phone: f.phone || '', plate: f.plate || '', from: f.moveIn || '', to: fd.get('to') || '', debt });
      else hist.push({ name: String(fd.get('prevName') || '').trim() || 'Önceki ev sahibi', role: 'Ev sahibi', phone: String(fd.get('prevPhone') || '').trim(), plate: '', from: '', to: fd.get('to') || '', debt });
      undoPush(f.id, 'Daire ' + f.no + ' sakin değişikliği');
      const own = st === 'Ev sahibi' ? { ownerName: '', ownerPhone: '' } : { ownerName: String(fd.get('ownerName') || '').trim(), ownerPhone: String(fd.get('ownerPhone') || '').trim() };
      if (empty) S.updateFlat(f.id, Object.assign({ history: hist, name: '', role: 'Ev sahibi', phone: '', plate: '', job: '', moveIn: '' }, own));
      else S.updateFlat(f.id, Object.assign({ history: hist, name, role: st, phone: String(fd.get('phone') || '').trim(), plate: '', job: '', moveIn: fd.get('moveIn') || '' }, own));
      render(); openModal(flatForm(S.flatById(f.id))); toast('Sakin değişikliği kaydedildi.', ['Geri al', 'flat-undo']);
    },
    flat(fd, form) {
      const id = form.dataset.id;
      const no = String(fd.get('no')).trim();
      if (!no) return toast('Daire numarasını yazın.');
      if (S.flats().some((f) => f.no === no && f.id !== id)) return toast('Bu numarada başka bir daire var.');
      const stRole = fd.get('role'), old = id ? S.flatById(id) : null;
      const data = { no, role: stRole === 'Kiracı' ? 'Kiracı' : 'Ev sahibi', name: String(fd.get('name')).trim(), phone: String(fd.get('phone')).trim(), plate: String(fd.get('plate')).trim(), job: String(fd.get('job') || '').trim(), moveIn: fd.get('moveIn') || '', startMonth: fd.get('startMonth') || '', ownerName: String(fd.get('ownerName')).trim(), ownerPhone: String(fd.get('ownerPhone')).trim(), emergencyName: String(fd.get('emergencyName')).trim(), emergencyPhone: String(fd.get('emergencyPhone')).trim(), note: String(fd.get('note')).trim(), noDues: fd.get('noDues') === 'on' || fd.get('manager') === 'on', manager: fd.get('manager') === 'on' };
      data.ownerUser = stRole === 'Kiracı' ? String(fd.get('ownerUser') || '') : '';
      if (stRole === 'Ev sahibi') { data.ownerName = ''; data.ownerPhone = ''; }
      if (stRole === 'Ev boş') {
        if (old && (old.name || old.phone)) {
          const dues = Number(S.get().settings.monthlyDues) || 0;
          data.history = (old.history || []).concat([{ name: old.name || '', role: old.role || '', phone: old.phone || '', plate: old.plate || '', from: old.moveIn || '', to: S.isoDate(S.clock.today()), debt: old.noDues ? 0 : S.flatLate(old, S.paidSet()).length * dues }]);
        }
        Object.assign(data, { name: '', phone: '', plate: '', job: '', moveIn: '' });
      }
      if (data.manager) S.flats().forEach((x) => { if (x.manager && x.id !== id) S.updateFlat(x.id, { manager: false }); });
      undoPush(id, id ? 'Daire ' + no + ' düzenlemesi' : 'Daire ' + no + ' ekleme');
      if (id) S.updateFlat(id, data); else undoNewId(S.addFlat(data).id);
      closeModal(); render(); toast('Daire kaydedildi', ['Geri al', 'flat-undo']);
    },
    task(fd, form) {
      const title = String(fd.get('title')).trim();
      if (!title) return toast('Başlığı yazın.');
      const id = form.dataset.id, old = id ? S.taskById(id) : null;
      const status = fd.get('status');
      const data = { title, note: String(fd.get('note')).trim(), priority: fd.get('priority'), status, due: fd.get('due') || '', estimate: S.parseAmount(fd.get('estimate')) || 0, suggestExpense: fd.get('suggestExpense') === 'on' };
      const shareOn = fd.get('shareOn') === 'on', shAmount = S.parseAmount(fd.get('shareAmount')) || 0;
      if (shareOn && !(shAmount > 0)) return toast('Katkı payı tutarını yazın.');
      data.share = shareOn ? { on: true, amount: shAmount, due: fd.get('shareDue') || '', exempt: fd.getAll('exempt'), ownerPays: fd.get('ownerPays') === 'on' } : (old && old.share ? Object.assign({}, old.share, { on: false }) : null);
      const becameDone = status === 'done' && (!old || old.status !== 'done');
      if (status === 'done') data.doneAt = fd.get('doneAt') || (becameDone ? todayIso() : (old && old.doneAt) || todayIso()); else data.doneAt = '';
      let saved;
      if (old) saved = S.updateTask(id, data); else saved = S.addTask(data);
      closeModal(); render();
      if (becameDone && saved.suggestExpense !== false && !saved.expenseTxId) openModal(taskExpForm(saved)); else toast('İş kaydedildi');
    },
    taskexp(fd, form) {
      const t = S.taskById(form.dataset.id);
      if (!t) return;
      const amount = S.parseAmount(fd.get('amount'));
      if (!(amount > 0)) return toast('Tutarı yazın.');
      const tx = S.addTx({ type: 'gider', category: fd.get('category'), amount, date: fd.get('date'), description: String(fd.get('description')).trim() || t.title });
      S.updateTask(t.id, { expenseTxId: tx.id });
      closeModal(); render(); toast('Gider kaydedildi');
    },
    tx(fd, form) {
      const amount = S.parseAmount(fd.get('amount'));
      const type = fd.get('type'), category = fd.get('category');
      if (!(amount > 0) && !(amount === 0 && type === 'gelir' && category === 'Aidat')) return toast('Tutarı yazın.');
      const data = { type, category, amount, date: fd.get('date'), description: String(fd.get('description')).trim(), flatId: '', period: fd.get('period') || '' };
      if (type === 'gelir' && category === 'Aidat') {
        data.flatId = fd.get('flatId'); data.period = fd.get('period') || String(fd.get('date')).slice(0, 7);
        if (!data.flatId) return toast('Aidat için daire seçin.');
        const f = S.flatById(data.flatId);
        if (!data.description) data.description = 'Aidat · Daire ' + f.no;
        const dup = S.txs().find((t) => t.type === 'gelir' && t.category === 'Aidat' && t.flatId === data.flatId && t.period === data.period && t.id !== form.dataset.id);
        if (dup && !window.confirm('Bu daire için ' + S.monthLabel(data.period) + ' aidatı zaten ödenmiş görünüyor. Yine de eklensin mi?')) return;
      }
      const id = form.dataset.id;
      const oldTx = id ? S.txs().find((x) => x.id === id) : null;
      if (oldTx && oldTx.taskId) { data.flatId = oldTx.flatId; data.taskId = oldTx.taskId; }
      if (id) S.updateTx(id, data); else S.addTx(data);
      closeModal(); render(); toast('Kayıt eklendi');
    },
    sharepay(fd, form) {
      const f = S.flatById(form.dataset.flat), t = S.taskById(form.dataset.task);
      if (!f || !t) return;
      const amount = S.parseAmount(fd.get('amount'));
      if (!(amount > 0)) return toast('Tutarı yazın.');
      S.addTx({ type: 'gelir', category: 'Katkı payı', flatId: f.id, taskId: t.id, amount, date: fd.get('date'), description: t.title + ' · Daire ' + f.no + ' katkı payı' });
      closeModal(); render(); toast('Ödeme kaydedildi');
    },
    pay(fd, form) {
      const amount = S.parseAmount(fd.get('amount'));
      if (!(amount >= 0)) return toast('Tutarı yazın (ödeme yoksa 0).');
      const f = S.flatById(form.dataset.flat), period = form.dataset.period, txId = form.dataset.tx;
      const data = { type: 'gelir', category: 'Aidat', flatId: f.id, period, amount, date: fd.get('date'), description: 'Aidat · Daire ' + f.no + ' · ' + S.monthLabel(period) };
      if (txId) S.updateTx(txId, data); else S.addTx(data);
      closeModal(); render(); toast('Ödeme kaydedildi');
    },
  };

  /* ---------- eylemler ---------- */
  async function doSync(interactive) {
    try {
      const r = await D.sync({ interactive: interactive !== false });
      if (r.status !== 'busy') toast('Google Drive ile eşitlendi');
    } catch (e) {
      toast(e.message === 'NEEDS_LOGIN' ? 'Eşitlemek için oturum gerekli: “Eşitle” düğmesine dokunun.' : 'Eşitleme yapılamadı: ' + e.message);
    }
    renderChrome();
    refreshIfIdle();
  }
  function refreshIfIdle() {
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && $('#main').contains(a)) return;
    if ($('#modal-root').firstChild) return;
    render();
  }
  async function acctSwitch() {
    try {
      const prev = D.state().email;
      const r = await D.connect(true);
      if (!r.changed) { toast('Aynı hesap seçildi.'); await doSync(true); return; }
      const p = await D.peek();
      if (!p.exists) { await D.sync({ interactive: true }); toast('Kayıtlar yeni hesaba aktarıldı.'); renderChrome(); render(); return; }
      pendingRemote = { data: p.data, prev };
      openModal('<h2>Google hesabını değiştir</h2><p class="sub">Yeni hesap: ' + esc(r.email) + '</p><p>Bu hesapta daha önce eşitlenmiş kayıtlar var. Ne yapalım?</p>' +
        '<div class="choices"><button class="choice" data-act="acct-use-remote"><b>Yeni hesaptaki kayıtları aç</b><small>Bu cihazdaki kayıtlar yedeklenir ve yeni hesaptaki kayıtlar kullanılır. Eski hesaptaki veriler silinmez.</small></button>' +
        '<button class="choice" data-act="acct-move-local"><b>Kayıtlarımı yeni hesaba taşı</b><small>Yeni hesaptaki mevcut kayıtların yerine bu cihazdakiler yazılır.</small></button></div>' +
        '<div class="actions"><span class="spacer"></span><button class="btn ghost" data-act="acct-cancel">Vazgeç</button></div>', { locked: true });
    } catch (e) { toast('Hesap değiştirilemedi: ' + e.message); }
  }

  const ACTS = {
    'modal-close': () => closeModal(),
    backdrop(el, e) { if (e.target === el && !$('#modal-root').dataset.locked) closeModal(); },
    more() {
      openModal('<h2>Daha fazla</h2><div class="choices">' + [['isler', 'İşler'], ['notlar', 'Bina notları']].concat(srvCfg().on ? [['bekleyenler', 'Bekleyenler' + (pendingCount() ? ' (' + pendingCount() + ')' : '')]] : [], [['raporlar', 'Raporlar'], ['ayarlar', 'Ayarlar']]).map((n) => '<a class="choice" href="#/' + n[0] + '" data-act="modal-close"><b>' + n[1] + '</b></a>').join('') + '</div>', { noFocus: true });
    },
    'sync-chip'() { const di = D.state(); if (!di.configured || !di.email) { location.hash = '#/ayarlar'; return; } doSync(true); },
    'drive-connect': async () => {
      try { await D.connect(false); closeModal(); await doSync(true); render(); } catch (e) { toast('Bağlanılamadı: ' + e.message); }
    },
    'drive-sync': () => doSync(true),
    'drive-switch': () => acctSwitch(),
    'drive-disconnect'() { if (window.confirm('Google Drive bağlantısı kesilsin mi? Kayıtlar bu cihazda kalır.')) { D.disconnect(); renderChrome(); render(); toast('Bağlantı kesildi'); } },
    'acct-use-remote'() { S.backupLocal('before_switch'); S.replaceData(pendingRemote.data); S.markSynced(); pendingRemote = null; closeModal(); renderChrome(); render(); toast('Yeni hesaptaki kayıtlar açıldı'); },
    'acct-move-local': async () => { S.setMeta({ forceOverwrite: true }); pendingRemote = null; closeModal(); await doSync(true); },
    'acct-cancel'() { D.disconnect(); pendingRemote = null; closeModal(); renderChrome(); render(); toast('Hesap değiştirme iptal edildi; Drive bağlantısı kesildi.'); },
    theme(el) { setTheme(el.dataset.v); render(); },
    install: async () => { if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; render(); } },
    'lock-set'() { APT.lock.dialog('set', () => { toast('Uygulama kilidi açıldı.'); render(); }); },
    'lock-change'() { APT.lock.dialog('change', () => { toast('Şifre değiştirildi.'); render(); }); },
    'lock-off'() { APT.lock.dialog('off', () => { toast('Kilit kapatıldı.'); render(); }); },
    'backup-dl'() { S.updateSettings({ lastBackup: Date.now() }); downloadFile('apartman-yedek-' + S.isoDate(S.clock.today()) + '.json', S.exportData(), 'application/json'); toast('Yedek dosyası indirildi.'); },
    export() { S.updateSettings({ lastBackup: Date.now() }); downloadFile('apartman-devir-' + S.isoDate(S.clock.today()) + '.json', S.exportData(), 'application/json'); toast('Devir dosyası oluşturuldu.'); },
    'flat-change'(el) { openModal(moveForm(S.flatById(el.dataset.id))); },
    'flat-info'(el) { const f = S.flatById(el.dataset.id); if (f) openModal(infoCard(f), { noFocus: true }); },
    'flat-open'(el) { openModal(flatForm(S.flatById(el.dataset.id))); },
    'flat-new'() { const n = S.flats().length + 1; openModal(flatForm({ no: String(n), role: 'Ev sahibi' })); },
    'flat-filter'(el) { ui.flatFilter = el.dataset.v; render(); },
    'flat-del'(el) {
      const f = S.flatById(el.dataset.id);
      if (window.confirm('Daire ' + f.no + ' silinsin mi? Bu daireye ait ödeme kayıtları kasa listesinde kalır.')) { undoPush(f.id, 'Daire ' + f.no + ' silme'); S.removeFlat(f.id); closeModal(); render(); toast('Daire silindi', ['Geri al', 'flat-undo']); }
    },
    'flat-statement'(el) { ui.report = 'ekstre'; ui.repFlat = el.dataset.id; closeModal(); if (route() === 'raporlar') render(); },
    'user-new'() { if (!S.flats().length) return toast('Önce daire ekleyin.'); openModal(userForm(null)); },
    'user-menu'(el) {
      const had = el.parentNode.querySelector('.umenu'); closeUserMenu(); if (had) return;
      const u = S.userById(el.dataset.id); if (!u) return;
      el.parentNode.insertAdjacentHTML('beforeend', '<div class="umenu" role="menu"><button type="button" role="menuitem" data-act="user-edit" data-id="' + u.id + '">Düzenle</button><button type="button" role="menuitem" data-act="user-toggle" data-id="' + u.id + '">' + (isActive(u) ? 'Pasifleştir' : 'Etkinleştir') + '</button><button type="button" role="menuitem" data-act="user-reset" data-id="' + u.id + '">Şifre sıfırla</button></div>');
    },
    'search-open'() { openSearch(); },
    'app-reload'() { hardReload(); },
    'sr-flat'(el) { const f = S.flatById(el.dataset.id); if (f) openModal(flatForm(f)); },
    'sr-user'(el) { const u = S.userById(el.dataset.id); if (u) openModal(userForm(u)); },
    'sr-tx'(el) { const t = S.txs().find((x) => x.id === el.dataset.id); if (t) openModal(txFormHtml(t, true)); },
    'user-edit'(el) { const u = S.userById(el.dataset.id); if (u) openModal(userForm(u)); },
    'note-new'() { openModal(noteForm(null)); },
    'note-edit'(el) { const n = notesList().find((x) => x.id === el.dataset.id); if (n) openModal(noteForm(n)); },
    'note-f'(el) { ui.noteF = el.dataset.v; render(); },
    'note-del'(el) {
      const n = notesList().find((x) => x.id === el.dataset.id); if (!n) return;
      if (window.confirm('“' + n.title + '” notu silinsin mi?')) { S.updateSettings({ notes: notesList().filter((x) => x.id !== n.id) }); closeModal(); render(); toast('Not silindi.'); srvSchedule(); }
    },
    'sr-note'(el) { const n = notesList().find((x) => x.id === el.dataset.id); if (n) openModal(noteForm(n)); },
    'user-del'(el) {
      const u = S.userById(el.dataset.id); if (!u) return;
      if (window.confirm('@' + u.username + ' kullanıcısı silinsin mi?')) { S.removeUser(u.id); S.addLog('Kullanıcı silindi: @' + u.username); closeModal(); render(); toast('Kullanıcı silindi.'); }
    },
    'user-reset'(el) {
      const u = S.userById(el.dataset.id); if (!u) return;
      openModal('<form data-form="user-reset" data-id="' + esc(u.id) + '"><h2>Şifre sıfırla</h2><p><b>@' + esc(u.username) + '</b> için yeni şifreyi siz belirleyin.</p>' +
        '<label class="f">Yeni şifre (en az 6 karakter)<input name="password" required minlength="6" autocomplete="off" autocapitalize="off" spellcheck="false"></label>' +
        '<p class="hint">Sakin girişten sonra şifresini kendisi değiştirebilir.</p>' +
        '<div class="actions"><span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Vazgeç</button><button class="btn primary">Şifreyi kaydet</button></div></form>');
    },
    'res-sel'(el) { el.select(); },
    'res-copy'() {
      const el = document.getElementById('res-url'); if (!el) return;
      const done = () => toast('Adres kopyalandı.');
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(el.value).then(done, () => { el.select(); document.execCommand('copy'); done(); });
      else { el.select(); document.execCommand('copy'); done(); }
    },
    'res-share'() {
      const url = residentUrl(), text = (S.get().settings.apartmentName || 'Apartman') + ' sakin girişi:';
      if (navigator.share) navigator.share({ title: 'Sakin girişi', text, url }).catch(() => {});
      else window.open('https://wa.me/?text=' + encodeURIComponent(text + ' ' + url), '_blank', 'noopener');
    },
    'user-toggle'(el) {
      const u = S.userById(el.dataset.id); if (!u) return;
      const on = !isActive(u);
      S.updateUser(u.id, { active: on, pasifAt: on ? '' : S.isoDate(S.clock.today()) });
      S.addLog('Kullanıcı ' + (on ? 'etkinleştirildi' : 'pasifleştirildi') + ': @' + u.username);
      render(); toast('@' + u.username + (on ? ' etkinleştirildi.' : ' pasifleştirildi, giriş yapamaz.'));
    },
    async 'srv-setup'() {
      const cfg = srvCfg(); let key = cfg.key;
      if (!key) { key = Array.from(window.crypto.getRandomValues(new Uint8Array(18))).map((x) => x.toString(16).padStart(2, '0')).join(''); S.updateSettings({ srvKey: key }); }
      let code = '';
      try { const r = await fetch('server/Code.gs', { cache: 'no-cache' }); if (!r.ok) throw new Error('http'); code = (await r.text()).replace("'__ADMIN_KEY__'", JSON.stringify(key)); } catch (e) { return toast('Sunucu betiği yüklenemedi. İnternet bağlantısını kontrol edin.'); }
      openModal('<h2>Sunucu kurulumu</h2><ol class="steps"><li><a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com</a> adresinde Google hesabınızla <b>Yeni proje</b> açın.</li>' +
        '<li>Açılan <b>Code.gs</b> dosyasındaki her şeyi silin, aşağıdaki kodu yapıştırıp <b>Kaydet</b>’e basın.</li>' +
        '<li><b>Dağıt → Yeni dağıtım</b> → tür <b>Web uygulaması</b>. “Yürüten” <b>Ben</b>, “Erişimi olan” <b>Herkes</b> olsun, <b>Dağıt</b>’a basın. İzin isterse onaylayın (“Gelişmiş → devam”).</li>' +
        '<li>Çıkan <b>Web uygulaması URL’sini</b> aşağıya yapıştırın.</li></ol>' +
        '<label class="f">Sunucu kodu<textarea id="srv-code" rows="6" readonly>' + esc(code) + '</textarea></label>' +
        '<div class="actions"><button type="button" class="btn ghost" data-act="srv-copy">Kodu kopyala</button></div>' +
        '<form data-form="srvurl"><label class="f">Web uygulaması URL’si<input name="url" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(cfg.url) + '" required></label>' +
        '<p id="srv-status" class="srv-status" role="status" aria-live="polite"></p>' +
        '<div class="actions">' + (cfg.on ? '<button type="button" class="btn ghost danger" data-act="srv-off">Bağlantıyı kaldır</button>' : '') + '<span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Kapat</button><button class="btn primary">Kaydet ve bağlan</button></div></form>', { noFocus: true });
    },
    'srv-copy'() {
      const ta = document.getElementById('srv-code'); if (!ta) return;
      const done = () => toast('Kod kopyalandı.');
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(done, () => { ta.select(); document.execCommand('copy'); done(); });
      else { ta.select(); document.execCommand('copy'); done(); }
    },
    'srv-off'() {
      if (!window.confirm('Sunucu bağlantısı kaldırılsın mı? Sakinler giriş yapamaz.')) return;
      S.updateSettings({ srvUrl: '' }); srv.list = null; srv.sig = ''; closeModal(); renderChrome(); render(); toast('Bağlantı kaldırıldı.');
    },
    async 'srv-sync'() {
      toast('Eşitleniyor…');
      const ok = await srvPush(true); await srvRefresh();
      toast(ok ? 'Sunucuya gönderildi.' : 'Sunucuya ulaşılamadı.');
    },
    async 'srv-refresh'() { await srvRefresh(); },
    'log-all'() { openModal('<h2>İşlem günlüğü (' + (ui.logAllList || []).length + ')</h2><div class="logall">' + (ui.logAllList || []).map((l) => '<div class="lrow static"><span class="who"><b>' + esc(l.text) + '</b><small>' + esc(stampIso(l.t)) + '</small></span></div>').join('') + '</div>'); },
    'announce-new'() { openModal(annForm(null)); },
    'announce-edit'(el) { const a = announceList().find((x) => x.id === el.dataset.id); if (a) openModal(annForm(a)); },
    'announce-del'(el) { if (!window.confirm('Duyuru silinsin mi?')) return; saveAnnounces(announceList().filter((x) => x.id !== el.dataset.id)); render(); toast('Duyuru silindi.'); },
    'claim-ok'(el) {
      const c = srvClaim(el.dataset.id); if (!c) return;
      openModal('<form data-form="claim-ok" data-id="' + c.id + '"><h2>Ödemeyi onayla</h2><dl class="infodl"><dt>Daire</dt><dd>' + esc(userFlatLabel(c.user, c.fid)) + '</dd><dt>Konu</dt><dd>' + esc(c.label) + '</dd>' + (c.note ? '<dt>Sakinin notu</dt><dd>' + esc(c.note) + '</dd>' : '') + '</dl>' +
        '<div class="two"><label class="f">Tutar (₺)<input name="amount" inputmode="decimal" required value="' + esc(String(c.amount).replace('.', ',')) + '"></label><label class="f">Ödeme tarihi<input type="date" name="date" required value="' + esc(S.isoDate(S.clock.today())) + '"></label></div>' +
        '<p class="hint">Onaylayınca ödeme gelir-gider tablosuna işlenir ve borçtan düşer.</p><div class="actions"><span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Vazgeç</button><button class="btn primary">Onayla</button></div></form>');
    },
    'claim-red'(el) {
      const c = srvClaim(el.dataset.id); if (!c) return;
      openModal('<form data-form="claim-red" data-id="' + c.id + '"><h2>Bildirimi reddet</h2><p class="hint">' + esc(userFlatLabel(c.user, c.fid)) + ' · ' + esc(c.label) + ' · ' + money(c.amount) + '</p><label class="f">Gerekçe (sakin görür)<input name="reason" maxlength="300" required></label>' +
        '<div class="actions"><span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Vazgeç</button><button class="btn primary">Reddet</button></div></form>');
    },
    'req-open'(el) {
      const q = srvReq(el.dataset.id); if (!q) return;
      openModal('<form data-form="req" data-id="' + q.id + '"><h2>Talep</h2><dl class="infodl"><dt>Daire</dt><dd>' + esc(userFlatLabel(q.user, q.fid)) + '</dd><dt>Başlık</dt><dd>' + esc(q.title) + '</dd>' + (q.text ? '<dt>Açıklama</dt><dd>' + esc(q.text) + '</dd>' : '') + '<dt>Tarih</dt><dd>' + esc(stampMs(q.at)) + '</dd></dl>' +
        '<label class="f">Durum<select name="status">' + Object.keys(REQ_ST).map((k) => '<option value="' + k + '"' + (q.status === k ? ' selected' : '') + '>' + REQ_ST[k] + '</option>').join('') + '</select></label>' +
        '<label class="f">Sakine görünen not<input name="note" maxlength="300" value="' + esc(q.note || '') + '"></label>' +
        '<div class="actions"><button type="button" class="btn ghost" data-act="req-task" data-id="' + q.id + '">' + (q.taskId ? 'İşe git' : 'İşe dönüştür') + '</button><span class="spacer"></span><button type="button" class="btn ghost" data-act="modal-close">Vazgeç</button><button class="btn primary">Kaydet</button></div></form>');
    },
    async 'req-task'(el) {
      const q = srvReq(el.dataset.id); if (!q) return;
      if (q.taskId && S.taskById(q.taskId)) { closeModal(); location.hash = '#/isler'; return; }
      const t = S.addTask({ title: q.title, note: 'Talep · ' + userFlatLabel(q.user, q.fid) + (q.text ? ' · ' + q.text : ''), priority: 'normal', status: 'open' });
      const r = await srvCall('a_req', { id: q.id, status: 'islemde', taskId: t.id });
      if (!r.ok) { S.removeTask(t.id); return toast('Sunucuya ulaşılamadı, iş eklenmedi.'); }
      q.taskId = t.id; q.status = 'islemde';
      S.addLog('Talep işe dönüştürüldü: ' + q.title);
      closeModal(); render(); toast('İşe dönüştürüldü. İş bitince talep “Çözüldü” olur.');
    },
    'flat-undo'(el) { undoFlat(el && el.dataset ? el.dataset.id : ''); },
    'hist-add'(el) { openModal(histAddForm(S.flatById(el.dataset.id))); },
    'hist-del'(el) {
      const f = S.flatById(el.dataset.id), i = Number(el.dataset.i);
      if (!f || !(f.history || [])[i]) return;
      if (!window.confirm('“' + (f.history[i].name || 'İsimsiz') + '” geçmiş kaydı silinsin mi? Bu kişiye ait borçlar şimdiki sakine ait görünür.')) return;
      undoPush(f.id, 'Daire ' + f.no + ' geçmiş kaydı silme');
      S.updateFlat(f.id, { history: f.history.filter((_, k) => k !== i) });
      render(); openModal(flatForm(S.flatById(f.id))); toast('Kayıt silindi', ['Geri al', 'flat-undo']);
    },
    'task-new'() { openModal(taskForm({})); },
    'task-open'(el) { const t = S.taskById(el.dataset.id); if (t) openModal(taskForm(t)); },
    'task-toggle'(el) {
      const t = S.taskById(el.dataset.id);
      if (!t) return;
      if (t.status === 'done') { S.updateTask(t.id, { status: 'open', doneAt: '' }); render(); toast('İş yeniden açıldı'); } else completeTask(t.id);
    },
    'task-del'(el) { if (window.confirm('Bu iş silinsin mi?')) { S.removeTask(el.dataset.id); closeModal(); render(); toast('İş silindi'); } },
    'task-exp-skip'() { closeModal(); toast('İş tamamlandı'); },
    'tx-new'() { openModal(txFormHtml({ type: 'gider' }, true)); },
    'tx-open'(el) { const t = S.txs().find((x) => x.id === el.dataset.id); if (t) openModal(txFormHtml(t, true)); },
    'tx-del'(el) { if (window.confirm('Bu kayıt silinsin mi?')) { S.removeTx(el.dataset.id); closeModal(); render(); toast('Kayıt silindi'); } },
    'kasa-csv'() {
      const rows = kasaFiltered().map((t) => [fmtDate(t.date), t.type === 'gelir' ? 'Gelir' : 'Gider', t.category, t.flatId ? (S.flatById(t.flatId) || {}).no || '' : '', t.period ? S.monthLabel(t.period) : '', t.description, numCsv(t.amount)]);
      downloadFile('gelir-gider-' + kasaPeriodLabel() + '.csv', csvText([['Tarih', 'Tür', 'Kategori', 'Daire', 'Ay', 'Açıklama', 'Tutar']].concat(rows)), 'text/csv;charset=utf-8');
    },
    'kasa-mon'(el) {
      const k = el.dataset.m, i = ui.kasaMonths.indexOf(k);
      if (i >= 0) ui.kasaMonths.splice(i, 1); else ui.kasaMonths.push(k);
      ui.kasaMonths.sort(); render();
    },
    'kasa-mon-all'() { ui.kasaMonths = []; render(); },
    'ayar-tab'(el) { ui.ayarTab = el.dataset.v; render(); },
    'aidat-tab'(el) { ui.aidatTab = el.dataset.v; render(); },
    'share-pay'(el) { openModal(shareForm(el.dataset.flat, el.dataset.task)); },
    'share-del'(el) { if (!window.confirm('Bu ödeme kaydı silinsin mi?')) return; S.removeTx(el.dataset.id); render(); openModal(shareForm(el.dataset.flat, el.dataset.task)); toast('Ödeme silindi'); },
    'aidat-prevonly'() { ui.aidatPrevOnly = !ui.aidatPrevOnly; render(); },
    'pay-open'(el) { openModal(payForm(el.dataset.flat, el.dataset.period)); },
    'pay-del'(el) { if (window.confirm('Bu ödeme kaydı silinsin mi?')) { S.removeTx(el.dataset.id); closeModal(); render(); toast('Ödeme silindi'); } },

    'rep-save'() { ui.repMenu = !ui.repMenu; render(); },
    'rep-pdf'() { ui.repMenu = false; render(); setTimeout(() => window.print(), 60); },
    'rep-csv'() { ui.repMenu = false; render(); if (currentCsv && currentCsv.csv) downloadFile(currentCsv.file + '.csv', csvText(currentCsv.csv), 'text/csv;charset=utf-8'); else toast('Bu rapor için Excel çıktısı yok.'); },
    'rep-img'() { ui.repMenu = false; render(); setTimeout(saveReportImage, 30); },
  };
  const CHANGES = {
    'rep-pick'(el) { ui.report = el.value; render(); },
    'task-status'(el) { const x = el.closest('form').querySelector('[data-sec=doneat]'); if (x) x.hidden = el.value !== 'done'; },
    'share-toggle'(el) { const x = el.closest('form').querySelector('[data-sec=sharef]'); if (x) x.hidden = !el.checked; },
    'move-role'(el) {
      const v = el.value, form = el.closest('form');
      form.querySelectorAll('[data-sec=new]').forEach((x) => { x.hidden = v === 'Ev boş'; });
      form.querySelectorAll('[data-sec=own]').forEach((x) => { x.hidden = v === 'Ev sahibi'; });
    },
    theme(el) { setTheme(el.value); render(); },
    'lock-wait'(el) { APT.lock.setWait(el.value); toast('Kaydedildi.'); },
    'user-role'(el) {
      const pr = ROLE_PERMS[el.value] || {};
      PERM_LABELS.forEach((x) => { const c = el.closest('form').querySelector('[name=perm_' + x[0] + ']'); if (c) c.checked = !!pr[x[0]]; });
    },
    'flat-mgr'(el) {
      const nd = el.closest('form').querySelector('[name=noDues]');
      if (nd) { if (el.checked) nd.checked = true; nd.disabled = el.checked; }
    },
    'flat-role'(el) {
      const v = el.value, form = el.closest('form');
      form.querySelectorAll('[data-sec=res]').forEach((x) => { x.hidden = v === 'Ev boş'; });
      form.querySelectorAll('[data-sec=own]').forEach((x) => { x.hidden = v === 'Ev sahibi'; });
    },
    'kasa-month'(el) { ui.kasaMonth = el.value; render(); },
    'kasa-mode'(el) { ui.kasaMode = el.value; render(); },
    'kasa-year'(el) { ui.kasaYear = Number(el.value); render(); },
    'kasa-from'(el) { ui.kasaFrom = el.value; render(); },
    'kasa-to'(el) { ui.kasaTo = el.value; render(); },
    'kasa-type'(el) { ui.kasaType = el.value; render(); },
    'task-filter'(el) { ui.taskFilter = el.value; render(); },
    'kasa-cat'(el) { ui.kasaCat = el.value; render(); },
    'kasa-flat'(el) { ui.kasaFlat = el.value; render(); },
    'aidat-year'(el) { ui.aidatYear = Number(el.value); render(); },
    'rep-month'(el) { ui.repMonth = el.value; render(); },
    'rep-year'(el) { ui.repYear = el.value; render(); },
    'rep-flat'(el) { ui.repFlat = el.value; render(); },
    import(el) {
      const file = el.files && el.files[0];
      if (!file) return;
      const rd = new FileReader();
      rd.onload = () => {
        if (!window.confirm('Bu cihazdaki kayıtlar silinip dosyadaki kayıtlarla değiştirilecek (eskisi yedeklenir). Devam edilsin mi?')) return;
        const r = S.importData(String(rd.result));
        if (!r.ok) return toast(r.error);
        closeModal(); renderChrome(); render();
        toast('Kayıtlar yüklendi.' + (D.state().email ? ' Drive\'a göndermek için “Şimdi eşitle”.' : ''));
      };
      rd.readAsText(file);
    },
  };

  function syncTxForm(form, target) {
    const type = (form.querySelector('input[name=type]:checked') || {}).value || 'gider';
    const sel = form.querySelector('select[name=category]');
    const cats = type === 'gelir' ? GELIR_CATS : GIDER_CATS;
    const legacy = sel.querySelector('option[data-legacy]');
    if (!cats.includes(sel.value) && !(legacy && legacy.value === sel.value)) {
      const keep = sel.value;
      sel.innerHTML = cats.map((c) => '<option>' + esc(c) + '</option>').join('');
      if (cats.includes(keep)) sel.value = keep;
    }
    const aidat = type === 'gelir' && sel.value === 'Aidat';
    form.querySelectorAll('.aidat-only').forEach((b) => { b.hidden = !aidat; });
    const per = form.querySelector('input[name=period]'), amt = form.querySelector('input[name=amount]'), date = form.querySelector('input[name=date]');
    if (target && target.name === 'period') per.dataset.auto = '';
    form.querySelector('.per-lbl').textContent = aidat ? 'Aidat dönemi' : 'Ay (isteğe bağlı)';
    if (aidat) {
      if (!per.value) { per.value = (date.value || S.isoDate(S.clock.today())).slice(0, 7); per.dataset.auto = '1'; }
      if (!amt.value) amt.value = String(S.get().settings.monthlyDues).replace('.', ',');
    } else if (per.dataset.auto === '1') {
      per.value = ''; per.dataset.auto = '';
    }
  }

  const closeUserMenu = () => document.querySelectorAll('.umenu').forEach((m) => m.remove());
  /* ---------- bekleme göstergesi ---------- */
  const BUSY_ACT = { 'srv-refresh': 'Yenileniyor…', 'srv-sync': 'Eşitleniyor…', 'drive-sync': 'Eşitleniyor…', 'drive-connect': 'Bağlanılıyor…', 'user-reset': 'Hazırlanıyor…', 'req-task': 'Dönüştürülüyor…' };
  const BUSY_FORM = { srvurl: 'Bağlanılıyor…', 'claim-ok': 'Onaylanıyor…', 'claim-red': 'Reddediliyor…', req: 'Kaydediliyor…', user: 'Kaydediliyor…', 'user-reset': 'Kaydediliyor…' };
  function spin(btn, r, txt) {
    if (!btn || !r || typeof r.then !== 'function' || btn.classList.contains('busy')) return;
    const old = btn.textContent;
    btn.classList.add('busy'); btn.setAttribute('aria-busy', 'true'); btn.style.pointerEvents = 'none';
    if (txt && btn.children.length === 0) btn.textContent = txt;
    const done = () => { if (!btn.isConnected) return; btn.classList.remove('busy'); btn.removeAttribute('aria-busy'); btn.style.pointerEvents = ''; if (txt && btn.children.length === 0) btn.textContent = old; };
    r.then(done, done);
  }

  /* ---------- olay bağlama ---------- */
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (ui.repMenu && !e.target.closest('.savewrap')) { ui.repMenu = false; render(); }
    if (!el) return;
    const fn = ACTS[el.dataset.act];
    if (fn) spin(el, fn(el, e), BUSY_ACT[el.dataset.act]);
    if (el.dataset.act !== 'user-menu') closeUserMenu();
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.umw')) closeUserMenu(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeUserMenu(); });
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('form[data-form]');
    if (!f) return;
    e.preventDefault();
    const h = FORMS[f.dataset.form];
    if (h) spin(e.submitter || f.querySelector('button.btn.primary'), h(new FormData(f), f), BUSY_FORM[f.dataset.form] || 'Kaydediliyor…');
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    const f = t.closest && t.closest('form[data-form="tx"]');
    if (f) syncTxForm(f, t);
    const c = t.closest && t.closest('[data-change]');
    if (c && CHANGES[c.dataset.change]) CHANGES[c.dataset.change](c);
  });
  document.addEventListener('pointerdown', (e) => {
    const h = e.target.closest && e.target.closest('.rsz'); if (!h) return;
    e.preventDefault(); e.stopPropagation();
    const key = h.dataset.rz, th = h.parentElement, tbl = th.closest('table'), x0 = e.clientX, w0 = th.getBoundingClientRect().width;
    const apply = (w) => {
      w = Math.max(70, Math.min(420, Math.round(w)));
      if (key === 'name') tbl.style.setProperty('--nw', w + 'px'); else { th.style.width = th.style.minWidth = th.style.maxWidth = w + 'px'; }
      return w;
    };
    let cur = w0;
    const mv = (ev) => { cur = apply(w0 + ev.clientX - x0); };
    const up = () => {
      document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.body.classList.remove('resizing');
      const m = cw(); m[key] = cur; try { localStorage.setItem('apt-borc-cw', JSON.stringify(m)); } catch (er) {}
    };
    document.body.classList.add('resizing');
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
  });
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.rsz')) { e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'flat-q') { ui.flatSearch = t.value; $('#flat-list').innerHTML = flatListHtml(); }
    else if (t.id === 'borc-q') { ui.borcSearch = t.value; if (borcRows) $('#borc-body').innerHTML = borcRows(); }
    else if (t.id === 'aidat-q') { ui.aidatSearch = t.value; if (aidatRows) $('#aidat-body').innerHTML = aidatRows(); }
    else if (t.id === 'task-q') { ui.taskSearch = t.value; $('#task-list').innerHTML = taskListHtml(); }
    else if (t.id === 'gs-q') { const r = document.getElementById('gs-res'); if (r) r.innerHTML = searchHtml(t.value); }
    else if (t.id === 'note-q') { ui.noteQ = t.value; const nl = document.getElementById('note-list'); if (nl) nl.innerHTML = noteListHtml(); }
    else if (t.id === 'kasa-q') { ui.kasaSearch = t.value; $('#kasa-list').innerHTML = kasaListHtml(); }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'k' && !residentMode && !(window.APT.lock && APT.lock.isLocked())) { e.preventDefault(); openSearch(); return; }
    if (e.key === 'Escape' && $('#modal-root').firstChild && !$('#modal-root').dataset.locked) closeModal();
  });
  window.addEventListener('hashchange', () => { if (APT.sakin.isResidentRoute() !== residentMode) { location.reload(); return; } if (residentMode) return; closeModal(); render(); window.scrollTo(0, 0); });
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; if (route() === 'ayarlar') render(); });
  window.addEventListener('online', () => { if (D.state().tokenValid && S.meta().dirty) doSync(false); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && D.state().tokenValid && S.meta().dirty) doSync(false); });
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const fn = () => { if (getTheme() === 'system') applyTheme('system'); };
    if (mq.addEventListener) mq.addEventListener('change', fn);
  }

  /* ---------- ana çizim ---------- */
  function render() {
    if (residentMode) return;
    if (APT.lock && APT.lock.isLocked()) return;
    renderChrome();
    const st = S.get().settings;
    const main = $('#main');
    main.innerHTML = VIEWS[route()]();
    document.title = (navItems().find((n) => n[0] === route()) || [0, 'Apartman Yönetimi'])[1] + ' · ' + (st.apartmentName || 'Apartman Yönetimi');
    if (!st.setupDone && !$('#modal-root').firstChild) openSetup();
  }
  S.onChange(() => { if (residentMode) return; renderChrome(); D.schedule(() => { renderChrome(); }); srvSchedule(); });
  if (!residentMode) {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) srvRefresh(); });
    setInterval(() => { if (!document.hidden) srvRefresh(); }, 180000);
    setTimeout(() => { if (srvCfg().on) srvPush(false).then(() => srvRefresh()); }, 1200);
  }

  function hardReload() {
    toast('Yenileniyor…');
    const done = () => location.reload();
    const clr = () => (window.caches ? caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))) : Promise.resolve());
    const reg = 'serviceWorker' in navigator ? navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister()))) : Promise.resolve();
    Promise.all([reg, clr()]).then(done, done);
  }
  APT.hardReload = hardReload;
  (function pullToRefresh() {
    let y0 = null, ind = null;
    const top = () => (document.scrollingElement ? document.scrollingElement.scrollTop : 0) <= 0;
    const blocked = (t) => t.closest && t.closest('.backdrop, .sheet, textarea, input, select, .utw, [class^=lk], [id^=lk]');
    document.addEventListener('touchstart', (e) => { y0 = (e.touches.length === 1 && top() && !blocked(e.target)) ? e.touches[0].clientY : null; }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (y0 == null) return;
      const d = e.touches[0].clientY - y0;
      if (d > 20) {
        if (!ind) { ind = document.createElement('div'); ind.className = 'ptr'; document.body.appendChild(ind); }
        ind.textContent = d > 110 ? 'Bırakın, yenilensin' : 'Yenilemek için aşağı çekin';
        ind.style.transform = 'translate(-50%,' + Math.min(d, 130) / 2 + 'px)';
      }
    }, { passive: true });
    document.addEventListener('touchend', (e) => {
      if (y0 != null && e.changedTouches[0].clientY - y0 > 110) hardReload();
      if (ind) { ind.remove(); ind = null; } y0 = null;
    }, { passive: true });
  })();
  applyTheme(getTheme());
  APT.app = { render, ui, openModal, closeModal, toast, ACTS, FORMS };
  if (residentMode) { APT.sakin.mount(); } else if (APT.lock && APT.lock.enabled()) { APT.lock.show(() => render()); } else render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then((r) => { document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); }); }).catch(() => {});
  }
})();
