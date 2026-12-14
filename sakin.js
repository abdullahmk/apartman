/* Sakin görünümü: Apps Script sunucusuyla çalışır (giriş, şifre değiştirme, ödeme bildirimi, talepler, duyuru).
   Şifre sunucuya hiç düz metin olarak gitmez: tarayıcıda PBKDF2 ile türetilen bir doğrulayıcı gönderilir. */
(function (g) {
  'use strict';
  const APT = g.APT = g.APT || {};
  const enc = new TextEncoder();
  const subtle = (g.crypto || {}).subtle;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const b64 = (buf) => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };
  const norm = (u) => String(u || '').trim().toLowerCase();

  async function verifier(username, password) {
    const base = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode('apt:' + norm(username)), iterations: 100000, hash: 'SHA-256' }, base, 256);
    return b64(bits);
  }
  function genPassword() {
    const ch = 'abcdefghjkmnpqrstuvwxyz23456789', a = g.crypto.getRandomValues(new Uint8Array(8));
    return Array.from(a).map((x) => ch[x % ch.length]).join('');
  }

  /* ---------- sunucu adresi ---------- */
  const URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/([A-Za-z0-9_-]+)\/exec\/?$/;
  const idFromUrl = (u) => { const m = URL_RE.exec(String(u || '').trim()); return m ? m[1] : ''; };
  const urlFromId = (id) => 'https://script.google.com/macros/s/' + id + '/exec';
  async function call(url, body) {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const to = ctl ? setTimeout(() => ctl.abort(), 30000) : 0;
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow', signal: ctl ? ctl.signal : undefined });
      let j = null;
      try { j = await r.json(); } catch (e) { return { ok: false, error: 'parse' }; }
      return j && typeof j === 'object' ? j : { ok: false, error: 'parse' };
    } catch (e) { return { ok: false, error: e && e.name === 'AbortError' ? 'timeout' : 'net' }; } finally { if (to) clearTimeout(to); }
  }

  /* ---------- yönetici tarafı: bir kullanıcının bölümünü hazırla ---------- */
  function blockFor(u) {
    const S = APT.store, st = S.get().settings, p = Object.assign({}, u.perms || {});
    const ids = (u.flatIds && u.flatIds.length ? u.flatIds : [u.flatId]).filter(Boolean), fls = ids.map((id) => S.flatById(id)).filter(Boolean);
    const owned = S.flats().filter((x) => x.ownerUser === u.id && x.role === 'Kiracı' && x.name && ids.indexOf(x.id) < 0), f = fls[0] || owned[0];
    if (p.bildir === undefined) p.bildir = u.role === 'Sakin';
    const dues = Number(st.monthlyDues) || 0, cur = S.curYm(), paid = S.paidSet();
    const iso = S.isoDate(S.clock.today());
    const prevOf = (h) => (h ? { name: h.name || '', role: h.role || '' } : null);
    const b = { v: 2, apt: st.apartmentName || '', at: iso, role: u.role, perms: p, flat: f ? { no: f.no, name: f.name || f.ownerName || '' } : null };
    const unit = (f, ow) => {
      const o = ow ? { ow: 1 } : {};
      if (p.aidat) {
        if (f.noDues) o.aidat = { muaf: true, rows: [], odenen: 0, borc: 0 };
        else {
          const txs = S.txs();
          let od = 0, br = 0;
          const rows = S.monthsBetween(S.flatStart(f), cur).reverse().map((per) => {
            const t = txs.find((x) => x.type === 'gelir' && x.category === 'Aidat' && x.flatId === f.id && x.period === per);
            if (t) { od += Number(t.amount); return { p: per, label: S.monthLabel(per), state: 'ok', date: t.date, amount: Number(t.amount) }; }
            if (S.isOverdue(per)) {
              if (prevOf(S.residentFor(f, per))) return null;   // önceki ev sahibi / kiracıdan kalan borç sakin ekranında gösterilmez
              br += dues; return { p: per, label: S.monthLabel(per), state: 'due', amount: dues };
            }
            return { p: per, label: S.monthLabel(per), state: 'fut', amount: dues };
          }).filter(Boolean);
          o.aidat = { muaf: false, rows, odenen: od, borc: br };
        }
      }
      if (p.katki) {
        o.katki = S.shareTasks().filter((t) => S.shareFlats(t).some((x) => x.id === f.id)).map((t) => {
          const s = S.shareState(t, f), h = S.residentForDate(f, S.shareDate(t));
          const r = { id: t.id, title: t.title, amount: s.amount, paid: s.paid, rest: s.rest, due: t.share.due || '', state: s.rest <= 0 ? 'ok' : s.paid > 0 ? 'part' : s.overdue ? 'due' : 'fut', prev: prevOf(h) };
          if (r.prev && r.rest > 0) return null;   // önceki sakinin borcu sakin ekranında gösterilmez
          if (t.note) r.note = String(t.note).slice(0, 600);
          if (S.shareOwnerPays(t, f)) r.o = 1;
          return r;
        }).filter(Boolean);
      }
      return o;
    };
    if (fls.length + owned.length > 1 || owned.length) b.units = fls.map((x) => Object.assign({ fid: x.id, flat: { no: x.no, name: x.name || x.ownerName || '' } }, unit(x, false))).concat(owned.map((x) => Object.assign({ fid: x.id, flat: { no: x.no, name: x.name || '' } }, unit(x, true))));
    else if (f) Object.assign(b, unit(f, false));
    if ((st.iban || st.bankName) && (p.aidat || p.katki)) b.pay = { bank: st.bankName || '', name: st.ibanName || '', iban: st.iban || '' };
    if (p.ozet) { const ms = S.monthSummary(cur); b.bu = { label: S.monthLabel(cur), gelir: ms.gelir, gider: ms.gider, kasa: S.balance(), paid: ms.paid, exp: ms.expected }; }
    const nts = (Array.isArray(st.notes) ? st.notes : []).filter((n) => n && n.share && n.title).sort((x, y) => (y.pin ? 1 : 0) - (x.pin ? 1 : 0) || (Number(y.u) || 0) - (Number(x.u) || 0)).slice(0, 20);
    if (nts.length) b.notes = nts.map((n) => ({ t: String(n.title).slice(0, 80), x: String(n.text || '').slice(0, 2000), pin: n.pin ? 1 : 0, at: n.u ? S.isoDate(new Date(Number(n.u))) : '' }));
    if (p.isler) {
      b.isler = S.tasks().map((t) => ({ title: t.title, status: t.status || 'open', priority: t.priority || 'normal', due: t.due || '', doneAt: t.doneAt || '', note: t.note ? String(t.note).slice(0, 600) : '' }));
    }
    if (p.rehber) {
      b.rehber = S.flats().map((x) => ({ no: x.no, role: x.name ? x.role : 'Ev boş', name: x.name || '', phone: x.phone || '', ownerName: x.ownerName || '', ownerPhone: x.ownerPhone || '', emergencyName: x.emergencyName || '', emergencyPhone: x.emergencyPhone || '', plate: x.plate || '', job: x.job || '', moveIn: x.moveIn || '' }));
    }
    if (p.ozet) {
      b.ozet = S.flats().map((x) => {
        const late = x.noDues ? 0 : S.flatLate(x, paid).length;
        let kr = 0; S.shareTasks().forEach((t) => { if (S.shareFlats(t).some((y) => y.id === x.id)) kr += S.shareState(t, x).rest; });
        return { no: x.no, name: x.name || x.ownerName || '', aidatAy: late, aidat: late * dues, katki: kr };
      });
    }
    return b;
  }

  /* ---------- sakin tarafı ---------- */
  const money = (n) => '₺' + Number(n || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
  const fmtD = (iso) => (iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '');
  const fmtT = (ms) => { if (!ms) return ''; const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear(); };
  const ICO = {
    not: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5"/>', phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>', theme: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 000 16z" fill="currentColor"/>', install: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
    aidat: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',
    katki: '<path d="M9.5 4v11.5a4 4 0 004 4h2M5 11.5l13-3.5M5 15.5l13-3.5"/>',
    isler: '<path d="M14.5 6.5l3 3M4 20l1-4L16 5a2.1 2.1 0 013 3L8 19l-4 1z"/>',
    talep: '<path d="M4 5h16v11H9l-5 4z"/>',
    hesap: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
    down: '<path d="M12 4v15M6 13l6 6 6-6"/>', up: '<path d="M12 20V5M6 11l6-6 6 6"/>', chev: '<path d="M9 6l6 6-6 6"/>', back: '<path d="M15 6l-6 6 6 6"/>', refresh: '<path d="M20 12a8 8 0 10-2.3 5.7M20 5v7h-7"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
    rehber: '<path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3V4zM5 17a3 3 0 013-3h11"/>', ozet: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', out: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>', home: '<path d="M4 21V7l8-4 8 4v14M4 21h16M9 21v-5h6v5M9 10h2M13 10h2M9 13h2M13 13h2"/>',
  };
  const ico = (n, sz, sw) => '<svg width="' + (sz || 24) + '" height="' + (sz || 24) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICO[n] + '</svg>';
  const hero = (label, amt, n, chipHtml, sub) => '<div class="rs-hero"><small>' + esc(label) + '</small><b class="' + (n ? 'warn' : 'okc') + '">' + amt + '</b><div>' + chipHtml + (sub ? '<span class="rs-hsub">' + esc(sub) + '</span>' : '') + '</div></div>';
  const kind = (h) => (h && h.role === 'Kiracı' ? 'kiracı' : h && h.role === 'Ev sahibi' ? 'ev sahibi' : 'sakin');
  const STAT = { open: 'Açık', doing: 'Devam ediyor', done: 'Tamamlandı' };
  const PRIO = { high: 'Yüksek', normal: 'Normal', low: 'Düşük' };
  const REQ = { alindi: ['Alındı', 'warn'], islemde: ['İşlemde', ''], cozuldu: ['Çözüldü', 'ok'], red: ['Reddedildi', 'warn'] };
  const INTRO = 'Aidat, katkı payı ve apartman işlerinin durumunu buradan takip edebilir; ödeme bildirimi ve taleplerinizi iletebilirsiniz.';
  const ERR = {
    bad: 'Kullanıcı adı veya şifre hatalı.',
    locked: 'Çok sayıda hatalı deneme. 15 dakika sonra tekrar deneyin.',
    net: 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.',
    nourl: 'Sunucu adresi bulunamadı. Yöneticinizin verdiği giriş adresini kullanın.',
    session: 'Oturum süresi doldu, lütfen yeniden giriş yapın.',
    off: 'Hesabınız pasif. Yöneticinize başvurun.',
    perm: 'Bu işlem için yetkiniz yok.',
    nodebt: 'Bu kalem için bildirim yapılamaz (borç görünmüyor).',
    amount: 'Tutar borçtan büyük olamaz.',
    dup: 'Bu kalem için zaten onay bekleyen bir bildiriminiz var.',
    title: 'Başlık en az 3 karakter olmalı.',
    limit: 'En fazla 3 açık talebiniz olabilir. Mevcut taleplerden biri sonuçlanınca yenisini gönderebilirsiniz.',
    weak: 'Yeni şifre çok kısa.',
    server: 'Sunucu hatası. Biraz sonra tekrar deneyin.',
    parse: 'Sunucudan geçersiz yanıt geldi. Biraz sonra tekrar deneyin.',
    timeout: 'Sunucu yanıt vermedi. Biraz sonra tekrar deneyin.',
  };
  const errText = (r) => ERR[r && r.error] || ERR.server;

  function tabsOf(b) {
    const p = b.perms || {}, t = [];
    if (p.aidat) t.push(['aidat', 'Aidat']);
    if (p.katki) t.push(['katki', 'Katkı payı']);
    if (p.isler) t.push(['isler', 'İşler']);
    if (p.rehber) t.push(['rehber', 'Daire rehberi']);
    if (p.ozet) t.push(['ozet', 'Genel durum']);
    if (p.bildir) t.push(['talep', 'Talepler']);
    if (b.notes && b.notes.length) t.push(['notlar', 'Bina notları']);
    t.push(['hesap', 'Hesabım']);
    return t;
  }
  const chip = (s, t) => '<span class="chip' + (s ? ' ' + s : '') + '">' + esc(t) + '</span>';
  const prevNote = (h) => (h ? '<small class="rs-prev">Önceki ' + kind(h) + ': ' + esc(h.name || 'isimsiz') + '</small>' : '');
  function table(head, rows) { return '<div class="rs-scroll"><table class="rs-t"><thead><tr>' + head.map((h) => '<th' + (h[1] ? ' class="r"' : '') + '>' + esc(h[0]) + '</th>').join('') + '</tr></thead><tbody>' + rows.map((r) => '<tr>' + r.map((c, i) => '<td' + (head[i] && head[i][1] ? ' class="r"' : '') + '>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'; }

  /* ana ekrana eklenince sakin giriş sayfası açılsın ve ad apartman adı olsun */
  const HOWTO = {
    chrome_a: ['Android · Chrome', ['Sağ üstteki <b>üç noktaya</b> dokunun', 'Ekranın sağ üst köşesinde: <b>⋮</b>'], ['<b>“Ana ekrana ekle”</b> yazısına dokunun', 'Listeden bu yazıyı bulun.'], ['<b>“Yükle”</b> düğmesine dokunun', 'Bazı telefonlarda <b>“Ekle”</b> yazar.'], ['Ana ekranda yeni simge çıktı', 'Telefonun ana ekranına bakın. Simge orada.']],
    samsung: ['Android · Samsung İnternet', ['Sağ alttaki <b>üç çizgiye</b> dokunun', 'Ekranın en altında, sağ köşede: <b>≡</b>'], ['<b>“Sayfa ekle”</b> (artı işareti) düğmesine dokunun', 'Bazı telefonlarda <b>“Geçerli sayfayı ekle”</b> yazar.'], ['<b>“Ana ekran”</b> yazısını seçin, sonra <b>“Ekle”</b> düğmesine dokunun', ''], ['Ana ekranda yeni simge çıktı', 'Telefonun ana ekranına bakın. Simge orada.']],
    firefox: ['Android · Firefox', ['Sağ üstteki <b>üç noktaya</b> dokunun', 'Ekranın sağ üst köşesinde: <b>⋮</b>'], ['<b>“Ana ekrana ekle”</b> yazısına dokunun', 'Bazı telefonlarda <b>“Yükle”</b> yazar.'], ['<b>“Ekle”</b> düğmesine dokunun', 'Çıkan küçük pencerede.'], ['Ana ekranda yeni simge çıktı', 'Telefonun ana ekranına bakın. Simge orada.']],
    safari: ['iPhone · Safari', ['Alttaki <b>Paylaş</b> düğmesine dokunun', 'Ortadaki, yukarı oklu kare simgesi: <b>⬆︎</b>. Görünmüyorsa sağ alttaki <b>⋯</b> düğmesine dokunup <b>Paylaş</b>’ı seçin.'], ['Parmağınızla yukarı kaydırın. <b>“Ana Ekrana Ekle”</b> yazısına dokunun', ''], ['Sağ üstteki <b>“Ekle”</b> yazısına dokunun', ''], ['Ana ekranda yeni simge çıktı', 'Telefonun ana ekranına bakın. Simge orada.']],
    chrome_i: ['iPhone · Chrome', ['Adres çubuğunun sağındaki <b>Paylaş</b> simgesine dokunun', 'Yukarı oklu kare simgesi: <b>⬆︎</b>'], ['Parmağınızla yukarı kaydırın. <b>“Ana Ekrana Ekle”</b> yazısına dokunun', ''], ['Sağ üstteki <b>“Ekle”</b> yazısına dokunun', ''], ['Ana ekranda yeni simge çıktı', 'Telefonun ana ekranına bakın. Simge orada.']],
  };
  const LAST = ['Ana ekranda yeni simge çıktı', 'Telefonun ana ekranına bakın. Simge orada.'];
  const andr = (label, name, m1, m2, i1, i2, c1, c2) => [label, [m1, m2], [i1, i2], [c1, c2], LAST];
  const ios = (label, name, m1, m2) => [label, [m1, m2], ['Parmağınızla yukarı kaydırın. <b>“Ana Ekrana Ekle”</b> yazısına dokunun', 'Bu seçenek hiç yoksa adresi <b>Safari</b>’de açıp aynı adımları orada yapın.'], ['Sağ üstteki <b>“Ekle”</b> yazısına dokunun', ''], LAST];
  Object.assign(HOWTO, {
    edge_a: andr('Android · Microsoft Edge', 'Edge', 'Alttaki <b>üç noktaya</b> dokunun', 'Ekranın en altında, ortada: <b>⋯</b>', '<b>“Telefona ekle”</b> veya <b>“Ana ekrana ekle”</b> yazısına dokunun', 'Listeyi aşağı kaydırmanız gerekebilir.', '<b>“Ekle”</b> veya <b>“Yükle”</b> düğmesine dokunun', 'Çıkan küçük pencerede.'),
    opera_a: andr('Android · Opera', 'Opera', 'Menü düğmesine dokunun', 'Sağ üstte <b>⋮</b> veya sağ altta Opera simgesi.', '<b>“Ana ekrana ekle”</b> yazısına dokunun', 'Bazı sürümlerde önce <b>“Ekle”</b>, sonra <b>“Ana ekran”</b> seçilir.', '<b>“Ekle”</b> düğmesine dokunun', 'Çıkan küçük pencerede.'),
    brave_a: andr('Android · Brave', 'Brave', 'Menü düğmesine dokunun', 'Sağ üstte veya sağ altta: <b>⋮</b>', '<b>“Ana ekrana ekle”</b> yazısına dokunun', 'Bazı sürümlerde <b>“Yükle”</b> yazar.', '<b>“Ekle”</b> veya <b>“Yükle”</b> düğmesine dokunun', 'Çıkan küçük pencerede.'),
    other_a: andr('Android · Diğer tarayıcı', 'Tarayıcınızı', 'Tarayıcının menüsünü açın', 'Genellikle <b>⋮</b> veya <b>≡</b> simgesi; sağ üstte ya da sağ altta bulunur.', '<b>“Ana ekrana ekle”</b>, <b>“Yükle”</b> veya <b>“Sayfa ekle”</b> yazısını bulun', 'Hiçbiri yoksa adresi <b>Chrome</b>’da açıp o adımları izleyin.', 'Çıkan pencerede <b>“Ekle”</b> düğmesine dokunun', ''),
    edge_i: ios('iPhone · Microsoft Edge', 'Edge', 'Alttaki <b>⋯</b> menüsüne, sonra <b>Paylaş</b>’a dokunun', 'Ekranın en altında, ortada.'),
    firefox_i: ios('iPhone · Firefox', 'Firefox', 'Menüye dokunun, sonra <b>Paylaş</b>’ı seçin', 'Menü <b>⋯</b> veya <b>≡</b> simgesidir; sağ altta ya da sağ üsttedir.'),
    opera_i: ios('iPhone · Opera', 'Opera', 'Menüye dokunun, sonra <b>Paylaş</b>’ı seçin', 'Menü sağ altta ya da sağ üsttedir.'),
    brave_i: ios('iPhone · Brave', 'Brave', 'Alttaki <b>⋯</b> menüsüne, sonra <b>Paylaş</b>’a dokunun', 'Ekranın en altında, sağ köşede.'),
    other_i: ios('iPhone · Diğer tarayıcı', 'Tarayıcınızı', '<b>Paylaş</b> simgesini bulun', 'Yukarı oklu kare simgesidir; adres çubuğunun yanında ya da menünün içindedir.'),
  });
  /* telefon → tarayıcı listesi (seçim kutuları) */
  const OSB = {
    android: ['Android', [['chrome_a', 'Chrome'], ['samsung', 'Samsung İnternet'], ['firefox', 'Firefox'], ['edge_a', 'Microsoft Edge'], ['opera_a', 'Opera'], ['brave_a', 'Brave'], ['other_a', 'Diğer tarayıcı']]],
    ios: ['iPhone', [['safari', 'Safari'], ['chrome_i', 'Chrome'], ['edge_i', 'Microsoft Edge'], ['firefox_i', 'Firefox'], ['opera_i', 'Opera'], ['brave_i', 'Brave'], ['other_i', 'Diğer tarayıcı']]],
  };
  const osOf = (k) => Object.keys(OSB).find((o) => OSB[o][1].some((x) => x[0] === k)) || '';
  const _ua = () => String((g.navigator || {}).userAgent || '');
  function detectOs() {
    const ua = _ua();
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (g.navigator.maxTouchPoints || 0) > 1) ? 'ios' : /Android/.test(ua) ? 'android' : '';
  }
  /* tarayıcıyı ve işletim sistemini kabaca tanır; emin değilse null (tüm talimatlar listelenir) */
  function detectHowto() {
    const ua = _ua(), os = detectOs();
    if (os === 'ios') return /CriOS/.test(ua) ? 'chrome_i' : /EdgiOS/.test(ua) ? 'edge_i' : /FxiOS/.test(ua) ? 'firefox_i' : /OPiOS|OPT\//.test(ua) ? 'opera_i' : 'safari';
    if (os === 'android') return /SamsungBrowser/.test(ua) ? 'samsung' : /EdgA/.test(ua) ? 'edge_a' : /OPR\/|OPT\//.test(ua) ? 'opera_a' : /Firefox/.test(ua) ? 'firefox' : /Chrome/.test(ua) ? 'chrome_a' : null;
    return null;
  }
  const isStandalone = () => !!((g.navigator || {}).standalone || (g.matchMedia && g.matchMedia('(display-mode: standalone)').matches));
  /* Android: tarayıcı "yüklenebilir" derse tek dokunuşla yükleme penceresi açılır (iPhone'da böyle bir yol yoktur) */
  let instEv = null, refreshAdd = () => {};
  if (g.addEventListener) {
    g.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); instEv = e; refreshAdd(); });
    g.addEventListener('appinstalled', () => { instEv = null; refreshAdd(); });
  }
  async function installNow() {
    const ev = instEv; if (!ev) return false;
    instEv = null;
    try { ev.prompt(); await ev.userChoice; } catch (e) { /* yoksay */ }
    refreshAdd(); return true;
  }
  function installMeta() {
    try {
      let cached = ''; try { cached = g.localStorage.getItem('apt.name') || ''; } catch (e) { /* yok */ }
      const name = cached || (g.APP_CONFIG || {}).APT_NAME || 'Apartman';
      const base = location.origin + location.pathname.replace(/[^/]*$/, '');
      const m = { name, short_name: name.length > 14 ? name.slice(0, 14) : name, lang: 'tr', start_url: location.href, scope: base, display: 'standalone', background_color: '#13203A', theme_color: '#13203A', icons: [
        { src: base + 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: base + 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: base + 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] };
      const link = document.querySelector('link[rel=manifest]');
      if (link) { if (installMeta.url) URL.revokeObjectURL(installMeta.url); installMeta.url = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/manifest+json' })); link.setAttribute('href', installMeta.url); }
      const t = document.querySelector('meta[name="apple-mobile-web-app-title"]'); if (t) t.setAttribute('content', name);
    } catch (e) { /* sessiz */ }
  }
  function mount() {
    const root = document.getElementById('app');
    document.body.classList.add('rs-mode');
    installMeta();
    if (!(() => { try { return g.localStorage.getItem('apt_theme'); } catch (e) { return ''; } })()) document.documentElement.dataset.theme = 'system';
    schemeFix(document.documentElement.dataset.theme || 'light');
    let sess = null, ifil = 'all', tab = '', panel = null, flash = '', url = '', busy = false, lastBtn = null, selFid = '';
    const BUSYTXT = { 'rs-ref': 'Yenileniyor…', data: 'Yenileniyor…', claim: 'Gönderiliyor…', req: 'Gönderiliyor…', chpw: 'Kaydediliyor…' };
    root.addEventListener('click', (e) => { lastBtn = e.target.closest && e.target.closest('button'); }, true);
    const resolveUrl = () => {
      const m = /^#\/sakin\/([A-Za-z0-9_-]+)/.exec(g.location.hash);
      try {
        if (m) { g.localStorage.setItem('apt.srvId', m[1]); return urlFromId(m[1]); }
        const s = g.localStorage.getItem('apt.srvId'); if (s) return urlFromId(s);
      } catch (e) { if (m) return urlFromId(m[1]); }
      const c = (g.APP_CONFIG || {}).SRV_ID;
      return c ? urlFromId(c) : '';
    };
    const unitsOf = () => (sess && sess.block && sess.block.units) || null;
    const curUnit = () => { const us = unitsOf(); return us ? us.find((x) => x.fid === selFid) || us[0] : null; };
    const curFid = () => { const u = curUnit(); return u ? u.fid : ''; };
    const mine = (x, k) => (x.ow ? !!k.o : !k.o);
    const unitDebt = (x) => (x.aidat && !x.ow ? Number(x.aidat.borc) || 0 : 0) + (x.katki || []).reduce((a, k) => a + (mine(x, k) && k.rest > 0 && (k.state === 'due' || k.prev) ? k.rest : 0), 0);
    const claimOf = (k, ref) => {
      const l = (sess.claims || []).filter((c) => c.kind === k && c.ref === ref && (c.fid || '') === curFid());
      return { pending: l.find((c) => c.status === 'bekliyor'), last: l[0] };
    };
    const claimCell = (k, ref, label, max) => {
      const c = claimOf(k, ref);
      if (c.pending) return chip('warn', 'Onay bekliyor') + '<small class="rs-prev">' + money(c.pending.amount) + ' · ' + fmtT(c.pending.at) + '</small>';
      const btn = '<button type="button" class="btn ghost sm" data-claim="' + k + '" data-ref="' + esc(ref) + '" data-label="' + esc(label) + '" data-max="' + max + '">Ödedim</button>';
      if (c.last && c.last.status === 'red') return chip('warn', 'Reddedildi') + (c.last.reason ? '<small class="rs-prev">' + esc(c.last.reason) + '</small>' : '') + '<br>' + btn;
      return btn;
    };
    const canClaim = () => !!((sess.block.perms || {}).bildir);

    function viewAidat(b) {
      const a = b.aidat;
      if (!a) return '<p class="muted">Bu bölüm sizin için kapalı.</p>';
      if (a.muaf) return '<p class="muted">Bu daire aidat takibi dışındadır.</p>';
      const cc = canClaim() && !b.ow;
      const rows0 = a.rows.filter((r) => !(r.state === 'due' && r.prev)), borc = rows0.reduce((x, r) => x + (r.state === 'due' ? Number(r.amount) || 0 : 0), 0), ayn = rows0.filter((r) => r.state === 'due').length;
      const ok = rows0.filter((r) => r.state === 'ok'), lastOk = ok[0];
      const dueRows = rows0.filter((r) => r.state === 'due'), oldest = dueRows[dueRows.length - 1];
      const heroH = borc
        ? hero('Güncel durumunuz', money(borc) + ' borç', borc, chip('warn', ayn + ' ay ödenmemiş'), 'Ödenen aidat: ' + money(a.odenen))
        : hero('Güncel durumunuz', 'Borcunuz yok', 0, chip('ok', 'Borç yok ✓'), (lastOk ? lastOk.label + ' aidatı ödendi · teşekkürler' : 'Ödenen aidat: ' + money(a.odenen)));
      const hb = borc && cc && oldest && !claimOf('aidat', oldest.p).pending
        ? '<button type="button" class="btn primary rs-hbtn" data-claim="aidat" data-ref="' + esc(oldest.p) + '" data-label="' + esc('Aidat · ' + oldest.label) + '" data-max="' + oldest.amount + '">Ödeme bildir</button>' : '';
      const last3 = !borc && ok.length ? '<h2 class="rs-h2">Son ödemeler</h2><div class="rc rs-last">' + ok.slice().sort((x, y) => String(y.date).localeCompare(String(x.date))).slice(0, 3).map((r) => '<div class="rc-row"><span>' + esc(fmtD(r.date)) + ' · ' + esc(r.label) + '</span><b>' + money(r.amount) + '</b></div>').join('') + '</div>' : '';
      return heroH + hb + yearGrid(rows0, b.at) + payCard(b) + last3 + '<h2 class="rs-h2">Aylar</h2><div class="rs-list">' +
        rows0.map((r) => {
          const act = cc && r.state === 'due' && !r.prev ? '<div class="rs-act">' + claimCell('aidat', r.p, 'Aidat · ' + r.label, r.amount) + '</div>' : '';
          const st = r.state === 'ok' ? chip('ok', 'Ödendi') : r.state === 'due' ? chip('warn', 'Borç') : chip('', 'Vadesi gelmedi');
          return '<div class="rc"><div class="rc-top"><div><b class="rc-t">' + esc(r.label) + '</b><span class="rc-s">' + (r.date ? 'Ödeme: ' + esc(fmtD(r.date)) : '') + '</span></div><div class="rc-r"><b>' + money(r.amount) + '</b>' + st + '</div></div>' + prevNote(r.prev) + act + '</div>';
        }).join('') + '</div>';
    }
    const MS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
    function yearGrid(rows, at) {
      const cy = Number(String(at || '').slice(0, 4)) || new Date().getFullYear(), map = {};
      rows.forEach((r) => { map[r.p] = r.state; });
      const years = [cy, cy - 1].filter((y) => rows.some((r) => String(r.p).slice(0, 4) === String(y)));
      if (!years.length) return '';
      return years.map((y) => '<div class="rc rs-yg"><b class="rc-t">' + y + '</b><div class="mg" role="list">' + MS.map((m, i) => {
        const st = map[y + '-' + String(i + 1).padStart(2, '0')];
        return '<i role="listitem" class="' + (st === 'ok' ? 'o' : st === 'due' ? 'b' : st === 'fut' ? 'f' : 'n') + '" title="' + (st === 'ok' ? 'Ödendi' : st === 'due' ? 'Borç' : st === 'fut' ? 'Vadesi gelmedi' : 'Kayıt yok') + '">' + m + '</i>';
      }).join('') + '</div></div>').join('') + '<div class="rs-lg"><span><i class="o"></i>Ödendi</span><span><i class="b"></i>Borç</span><span><i class="f"></i>Vadesi gelmedi</span></div>';
    }
    const fmtIban = (v) => String(v || '').replace(/\s+/g, '').replace(/(.{4})/g, '$1 ').trim();
    function payCard(b) {
      const p = b.pay; if (!p) return '';
      return '<div class="rc rs-pay"><b class="rc-t">Ödeme bilgileri</b><span class="rc-s">Aidatı bu hesaba yatırın</span>' +
        (p.bank ? '<div class="rg-kv"><span>Banka</span><b>' + esc(p.bank) + '</b></div>' : '') + (p.name ? '<div class="rg-kv"><span>Hesap sahibi</span><b>' + esc(p.name) + '</b></div>' : '') +
        (p.iban ? '<div class="rs-iban"><code>' + esc(fmtIban(p.iban)) + '</code><button type="button" class="btn ghost sm" data-copy="' + esc(p.iban) + '">Kopyala</button></div>' : '') + '</div>';
    }
    function viewKatki(b) {
      if (!b.katki) return '<p class="muted">Bu bölüm sizin için kapalı.</p>';
      if (!b.katki.length) return '<p class="muted">Katkı payı toplanan bir iş yok.</p>';
      const cc = canClaim();
      const tr = b.katki.reduce((x, k) => x + ((b.ow ? !!k.o : !k.o) && k.rest > 0 && (k.state === 'due' || k.prev) ? k.rest : 0), 0);
      return payCard(b) + (b.ow ? '<p class="muted rs-pad">Ev sahibi olarak görüntülüyorsunuz. Ödeme düğmesi yalnızca “ev sahibi öder” işaretli paylarda çıkar.</p>' : '') + hero('Kalan katkı payı', money(tr), tr, tr ? chip('warn', 'Ödeme bekleniyor') : chip('ok', 'Borç yok'), 'Ödenen: ' + money(b.katki.reduce((x, k) => x + k.paid, 0))) + '<h2 class="rs-h2">İşler</h2><div class="rs-list">' +
        b.katki.map((k, ki) => {
          const act = cc && k.rest > 0 && !k.prev && (b.ow ? !!k.o : !k.o) ? '<div class="rs-act">' + claimCell('katki', k.id, 'Katkı payı · ' + k.title, k.rest) + '</div>' : '';
          const st = k.o && !b.ow ? chip('', 'Ev sahibinde') : k.state === 'ok' ? chip('ok', 'Ödendi') : k.state === 'part' ? chip('', 'Kısmi') : k.state === 'due' ? chip('warn', 'Kalan ' + money(k.rest)) : chip('', 'Vadesi gelmedi');
          const pct = k.amount > 0 ? Math.max(0, Math.min(100, Math.round(100 * k.paid / k.amount))) : 0;
          return '<div class="rc"><div class="rc-top">' + jobBtn('k', ki, k.title, k.note) + '<span class="rc-ch">' + ico('chev', 22) + '</span></div>' + prevNote(k.prev) +
            '<div class="rc-row">' + st + '<span class="rc-s">' + (k.due ? 'Son ödeme ' + esc(fmtD(k.due)) : '') + '</span></div>' +
            (k.o && !b.ow ? '<small class="rs-prev">Ev sahibi tarafından ödenir (sizden istenmez)</small>' : '') +
            '<div class="rc-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></div><div class="rc-row rc-nums"><span>Tutar ' + money(k.amount) + '</span><span>Ödenen ' + money(k.paid) + '</span></div>' + act + '</div>';
        }).join('') + '</div>';
    }
    const jobBtn = (kind, i, title, note) => '<button type="button" class="rs-job" data-job="' + kind + ':' + i + '">' + esc(title) + '</button>';
    function viewIsler(b) {
      if (!b.isler) return '<p class="muted">Bu bölüm sizin için kapalı.</p>';
      if (!b.isler.length) return '<p class="muted">Henüz iş eklenmemiş.</p>';
      const order = { doing: 0, open: 1, done: 2 };
      const IF = [['all', 'Tümü'], ['open', 'Açık'], ['doing', 'Devam'], ['done', 'Bitti']];
      const l = b.isler.slice().sort((x, y) => (order[x.status] - order[y.status]) || String(x.due || '9999').localeCompare(String(y.due || '9999'))).filter((t) => ifil === 'all' || (t.status || 'open') === ifil);
      return '<div class="rs-seg" role="group" aria-label="Durum süzgeci">' + IF.map((f) => '<button type="button" data-ifil="' + f[0] + '" class="' + (ifil === f[0] ? 'on' : '') + '" aria-pressed="' + (ifil === f[0]) + '">' + f[1] + '</button>').join('') + '</div>' +
        (l.length ? '<div class="rs-list">' + l.map((t) => '<div class="rc"><div class="rc-top">' + jobBtn('i', b.isler.indexOf(t), t.title, t.note) + '<span class="rc-ch">' + ico('chev', 22) + '</span></div><div class="rc-row">' + chip(t.status === 'done' ? 'ok' : t.status === 'doing' ? '' : 'warn', STAT[t.status] || 'Açık') + chip('', (PRIO[t.priority] || 'Normal') + ' öncelik') + '<span class="rc-s">' + (t.status === 'done' ? (t.doneAt ? 'Bitti: ' + esc(fmtD(t.doneAt)) : '') : (t.due ? 'Son: ' + esc(fmtD(t.due)) : '')) + '</span></div></div>').join('') + '</div>' : '<p class="muted rs-pad">Bu durumda iş yok.</p>');
    }
    const backMore = () => '<button type="button" class="rs-back" data-tab="hesap">' + ico('back', 22, 2.4) + 'Daha fazla</button>';
    function viewRehber(b) {
      if (!b.rehber) return '<p class="muted">Bu bölüm sizin için kapalı.</p>';
      const tel = (n) => '<a href="tel:' + esc(String(n).replace(/[^\d+]/g, '')) + '">' + esc(n) + '</a>';
      const kv = (k, v) => (v ? '<div class="rg-kv"><span>' + k + '</span><b>' + v + '</b></div>' : '');
      const person = (n, p) => (n || p ? (n ? esc(n) : '') + (p ? (n ? '<br>' : '') + tel(p) : '') : '');
      return backMore() + '<p class="muted rs-pad">Bu bilgiler tüm sakinlerle paylaşılır.</p><div class="rs-list">' + b.rehber.map((x) => '<div class="rc rg"><div class="rg-top"><span class="rg-no">Daire ' + esc(x.no) + '</span>' + chip(x.name ? '' : 'warn', x.role || (x.name ? 'Sakin' : 'Ev boş')) + '</div>' +
        '<div class="rg-name">' + esc(x.name || 'Ev boş') + '</div>' + (x.phone ? '<a class="rg-call" href="tel:' + esc(String(x.phone).replace(/[^\d+]/g, '')) + '">' + ico('phone', 20, 2) + esc(x.phone) + '</a>' : '') +
        kv('Ev sahibi', person(x.ownerName, x.ownerPhone)) + kv('Acil durum kişisi', person(x.emergencyName, x.emergencyPhone)) + kv('Araç plakası', esc(x.plate || '')) + kv('Meslek', esc(x.job || '')) + kv('Giriş tarihi', x.moveIn ? esc(fmtD(x.moveIn)) : '') + '</div>').join('') + '</div>';
    }
    function viewNotlar(b) {
      if (!b.notes || !b.notes.length) return backMore() + '<p class="muted">Henüz paylaşılan not yok.</p>';
      return backMore() + '<p class="muted rs-pad">Yönetimin sakinlerle paylaştığı bilgiler.</p><div class="rs-list">' + b.notes.map((n) => '<div class="rc rs-note"><b class="rc-t">' + (n.pin ? '📌 ' : '') + esc(n.t) + '</b>' + (n.x ? '<div class="rs-nt">' + esc(n.x) + '</div>' : '') + (n.at ? '<small class="rs-prev">Güncelleme: ' + esc(fmtD(n.at)) + '</small>' : '') + '</div>').join('') + '</div>';
    }
    function viewOzet(b) {
      if (!b.ozet) return '<p class="muted">Bu bölüm sizin için kapalı.</p>';
      const ta = b.ozet.reduce((x, r) => x + r.aidat, 0), tk = b.ozet.reduce((x, r) => x + r.katki, 0);
      const bu = b.bu ? (() => { const pc = b.bu.exp ? Math.round(100 * b.bu.paid / b.bu.exp) : 0; return '<div class="rc rs-bu"><b class="rc-t">Bu ay apartmanda · ' + esc(b.bu.label) + '</b><div class="rs-kpis"><div><small>Gelir</small><b>' + money(b.bu.gelir) + '</b></div><div><small>Gider</small><b>' + money(b.bu.gider) + '</b></div><div><small>Kasa</small><b>' + money(b.bu.kasa) + '</b></div></div><div class="rc-bar" aria-hidden="true"><i style="width:' + pc + '%"></i></div><span class="rc-s">' + b.bu.paid + ' / ' + b.bu.exp + ' daire bu ay aidatını ödedi</span></div>'; })() : '';
      return backMore() + bu + '<div class="rs-kpis"><div><small>Geciken aidat</small><b class="' + (ta ? 'warn' : '') + '">' + money(ta) + '</b></div><div><small>Kalan katkı payı</small><b class="' + (tk ? 'warn' : '') + '">' + money(tk) + '</b></div></div>' +
        table([['Daire'], ['Sakin'], ['Aidat borcu', 1], ['Katkı payı kalan', 1]], b.ozet.map((r) => [esc(r.no), esc(r.name || '—'), r.aidatAy ? money(r.aidat) + '<small class="rs-prev">' + r.aidatAy + ' ay</small>' : '—', r.katki ? money(r.katki) : '—']));
    }
    function viewTalep() {
      const l = sess.reqs || [], open = l.filter((q) => q.status === 'alindi' || q.status === 'islemde').length;
      return '<div class="rs-bar"><span class="muted">Açık talep: ' + open + ' / 3</span><button type="button" class="btn primary" data-newreq>+ Yeni talep</button></div>' +
        (l.length ? l.map((q) => {
          const s = REQ[q.status] || REQ.alindi;
          return '<div class="rs-item rc"><div class="rs-line"><span>' + (unitsOf() && q.fno ? '<span class="tag">Daire ' + esc(q.fno) + '</span>' : '') + '<b>' + esc(q.title) + '</b></span>' + chip(s[1], s[0]) + '</div>' +
            '<small class="rs-prev">' + esc(fmtT(q.at)) + (q.note ? ' · Yönetici notu: ' + esc(q.note) : '') + '</small></div>';
        }).join('') : '<p class="muted">Henüz talep göndermediniz.</p>');
    }
    /* önceki sakine ait ödenmemiş katkı payları sakin ekranında gösterilmez (eski sunucu verisi için de) */
    const cleanBlock = (b) => {
      const cl = (x) => { if (x && x.katki) x.katki = x.katki.filter((k) => !(k.prev && k.rest > 0)); };
      if (b) { cl(b); (b.units || []).forEach(cl); }
      return b;
    };
    const THEMES = [['light', 'Açık'], ['dark', 'Koyu'], ['system', 'Sistemle aynı']];
    const getTheme = () => lsGet('apt_theme') || 'system';
    /* tarayıcının (örn. Edge iPhone) kendi karartmasını engelle: sayfa hem açık hem koyu temayı kendisi çiziyor */
    function schemeFix(v) {
      let cs = document.querySelector('meta[name="color-scheme"]'); if (!cs) { cs = document.createElement('meta'); cs.name = 'color-scheme'; document.head.appendChild(cs); }
      cs.content = 'light dark'; document.documentElement.style.colorScheme = v === 'dark' ? 'dark' : 'light dark';
    }
    function applyTheme(v) {
      document.documentElement.dataset.theme = v; lsSet('apt_theme', v);
      schemeFix(v);
      const dark = v === 'dark' || (v === 'system' && g.matchMedia && g.matchMedia('(prefers-color-scheme: dark)').matches);
      const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', dark ? '#0E1626' : '#13203A');
    }
    const themeSel = () => '<div class="rs-theme" role="group" aria-label="Görünüm"><small>Görünüm</small><div>' + THEMES.map((t) => '<button type="button" data-theme="' + t[0] + '" class="' + (getTheme() === t[0] ? 'on' : '') + '" aria-pressed="' + (getTheme() === t[0]) + '">' + t[1] + '</button>').join('') + '</div></div>';
    const themeBtns = () => '<div class="rs-theme" role="group" aria-label="Görünüm"><div>' + THEMES.map((t) => '<button type="button" data-theme="' + t[0] + '" class="' + (getTheme() === t[0] ? 'on' : '') + '" aria-pressed="' + (getTheme() === t[0]) + '">' + t[1] + '</button>').join('') + '</div></div>';
    const bindTheme = () => root.querySelectorAll('[data-theme]').forEach((el) => { el.onclick = () => { applyTheme(el.dataset.theme); root.querySelectorAll('[data-theme]').forEach((x) => { const on = x.dataset.theme === el.dataset.theme; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); }); }; });
    function viewHesap(s) {
      const b = s.block, p = b.perms || {}, us = unitsOf();
      const row = (t, ic, tone, title, sub) => '<button type="button" class="hg-row" data-tab="' + t + '"><span class="hg-ic t-' + tone + '">' + ico(ic, 22) + '</span><span class="hg-t"><b>' + title + '</b><small>' + sub + '</small></span>' + ico('chev', 20) + '</button>';
      const who = us ? 'Daire ' + us.map((x) => x.flat.no).join(' + ') : b.flat ? 'Daire ' + b.flat.no : 'Kullanıcı', nm = us ? '' : b.flat && b.flat.name ? b.flat.name : '';
      const grp = (title, rows) => (rows.filter(Boolean).length ? '<section class="hg"><h4>' + title + '</h4><div class="hg-box">' + rows.filter(Boolean).join('') + '</div></section>' : '');
      return '' +
        grp('Bilgi', [b.notes && b.notes.length ? row('notlar', 'not', 'green', 'Bina notları', b.notes.length + ' not · yönetimden duyurular ve bilgiler') : '', p.rehber ? row('rehber', 'rehber', 'blue', 'Daire rehberi', 'Komşular ve acil durum numaraları') : '', p.ozet ? row('ozet', 'ozet', 'teal', 'Genel durum', 'Dairelerin borç özeti') : '']) +
        grp('Uygulama', ['<div id="rs-addrw">' + addRow() + '</div>', '<div class="hg-theme"><span class="hg-ic t-purple">' + ico('theme', 22) + '</span><div class="hg-t"><b>Görünüm</b>' + themeBtns() + '</div></div>']) +
        grp('Hesap', ['<details class="hg-pw"><summary><span class="hg-ic t-amber">' + ico('lock', 22) + '</span><span class="hg-t"><b>Şifre değiştir</b><small>Kullanıcı şifrenizi güncelleyin</small></span>' + ico('chev', 20) + '</summary>' +
          '<form id="rs-pw" class="hg-form">' +
          '<label class="f">Mevcut şifre<input type="password" name="o" autocomplete="current-password" required></label>' +
          '<label class="f">Yeni şifre<input type="password" name="n1" autocomplete="new-password" minlength="6" required></label>' +
          '<label class="f">Yeni şifre (tekrar)<input type="password" name="n2" autocomplete="new-password" minlength="6" required></label>' +
          '<div class="actions"><button class="btn primary">Şifreyi değiştir</button></div></form></details>']) +
        '<button type="button" class="hg-out" id="rs-out">' + ico('out', 22) + 'Çıkış yap</button>';
    }
    function panelClaim() {
      const p = panel;
      return '<form id="rs-claim" class="rs-form"><h3>Ödeme bildirimi</h3><p><b>' + (curUnit() ? 'Daire ' + esc(curUnit().flat.no) + ' · ' : '') + esc(p.label) + '</b><br><small class="muted">Kalan borç: ' + money(p.max) + '</small></p>' +
        '<label class="f">Tutar (₺)<input name="amount" inputmode="decimal" required value="' + esc(String(p.max).replace('.', ',')) + '"></label>' +
        '<label class="f">Not (isteğe bağlı)<input name="note" maxlength="300" placeholder="Örn. elden verdim / havale yaptım"></label>' +
        '<p class="muted">Yönetici onaylayınca ödeme kaydedilir. Onaya kadar borç düşmez.</p>' +
        '<div class="actions"><button type="button" class="btn ghost" data-cancel>Vazgeç</button><button class="btn primary">Bildir</button></div></form>';
    }
    function panelJob() {
      const p = panel, b = sess.block, cu = curUnit();
      const t = p.kind === 'i' ? (b.isler || [])[p.i] : ((cu ? cu.katki : b.katki) || [])[p.i];
      if (!t) return '<div class="actions"><button type="button" class="btn ghost" data-cancel>‹ Geri</button></div>';
      const meta = p.kind === 'i'
        ? chip(t.status === 'done' ? 'ok' : t.status === 'doing' ? '' : 'warn', STAT[t.status] || 'Açık') + ' <span class="muted">' + esc(PRIO[t.priority] || 'Normal') + ' öncelik</span>' + '<p class="muted">' + (t.status === 'done' ? (t.doneAt ? 'Bitti: ' + fmtD(t.doneAt) : '') : (t.due ? 'Son tarih: ' + fmtD(t.due) : '')) + '</p>'
        : '<p class="muted">Katkı payı: ' + money(t.amount) + (t.due ? ' · Son ödeme: ' + fmtD(t.due) : '') + '</p>';
      return '<div class="rs-jobv"><button type="button" class="btn ghost sm" data-cancel>‹ Geri</button><h3>' + esc(t.title) + '</h3>' + meta +
        '<h4>Açıklama</h4><div class="rs-jnote">' + (t.note ? esc(t.note) : '<span class="muted">Bu iş için açıklama yazılmamış.</span>') + '</div></div>';
    }
    function panelReq() {
      const cu = curUnit();
      return '<form id="rs-req" class="rs-form"><h3>Yeni talep</h3>' + (cu ? '<p class="muted">Daire ' + esc(cu.flat.no) + ' için gönderilir.</p>' : '') + '' +
        '<label class="f">Başlık<input name="title" required minlength="3" maxlength="100"></label>' +
        '<label class="f">Açıklama<textarea name="text" rows="4" maxlength="1000"></textarea></label>' +
        '<div class="actions"><button type="button" class="btn ghost" data-cancel>Vazgeç</button><button class="btn primary">Gönder</button></div></form>';
    }

    const lsGet = (key) => { try { return g.localStorage.getItem(key) || ''; } catch (e) { return ''; } };
    const lsSet = (key, v) => { try { g.localStorage.setItem(key, v); } catch (e) { /* yoksay */ } };
    /* "Beni hatırla": oturum anahtarı bu cihazda saklanır, şifre saklanmaz */
    const remGet = () => { try { const o = JSON.parse(lsGet('apt.sess') || 'null'); return o && o.t && o.u ? o : null; } catch (e) { return null; } };
    const remSave = () => { if (sess && sess.remember) lsSet('apt.sess', JSON.stringify({ t: sess.token, u: sess.user })); };
    const remClear = () => { try { g.localStorage.removeItem('apt.sess'); } catch (e) { /* yoksay */ } };
    const aptName = () => (sess && sess.block && sess.block.apt) || lsGet('apt.name') || (g.APP_CONFIG || {}).APT_NAME || 'Apartman';
    const shell = (inner, head) => {
      document.title = aptName() + (sess ? '' : ' · Kullanıcı girişi');
      root.innerHTML = '<div class="rs' + (sess ? ' rs-in' : '') + '">' + (sess
        ? '<div class="rs-top"><div><small class="rs-an">' + esc(aptName()) + '</small><h1 class="rs-h1">' + esc(head || '') + '</h1></div><button type="button" class="rs-ib" id="rs-ref" aria-label="Yenile">' + ico('refresh', 22) + '</button></div>'
        : '<div class="rs-top rs-lgn"><span class="rs-logo">' + ico('home', 40, 1.8) + '</span><b>' + esc(aptName()) + '</b><span>Kullanıcı girişi</span></div>') + inner + '</div>';
    };
    function howtoBody(key) {
      if (!key) return '<p class="muted rs-pad">Adımlar burada görünecek.</p>';
      const d = HOWTO[key];
      return '<ol class="rs-steps">' + d.slice(1).map((x, i) => '<li class="rs-step"><span class="rs-sn">' + (i + 1) + '</span><div><b>' + x[0] + '</b>' + (x[1] ? '<p>' + x[1] + '</p>' : '') + '</div></li>').join('') + '</ol>';
    }
    const brOpts = (os, key) => '<option value="">' + 'Seçin…' + '</option>' + (os ? OSB[os][1].map((x) => '<option value="' + x[0] + '"' + (x[0] === key ? ' selected' : '') + '>' + esc(x[1]) + '</option>').join('') : '');
    function drawHowto(key, fromLogin) {
      const auto = detectHowto(); key = key || auto || '';
      let os = osOf(key) || detectOs();
      shell('<button type="button" class="rs-back" id="rs-hback">' + ico('back', 22, 2.4) + (fromLogin ? 'Girişe dön' : 'Geri') + '</button><h2 class="rs-h2">Telefonunuza uygulama gibi ekleyin</h2><p class="muted rs-pad">' + (key && key === auto ? 'Telefonunuz ve tarayıcınız otomatik seçildi. Yanlışsa aşağıdan değiştirin.' : 'Telefonunuzu ve tarayıcınızı seçin; adımlar altta görünecek.') + '</p>' +
        '<div class="rs-hdd"><label class="f">Telefon<select id="hw-os"><option value="">Seçin…</option>' + Object.keys(OSB).map((o) => '<option value="' + o + '"' + (o === os ? ' selected' : '') + '>' + OSB[o][0] + '</option>').join('') + '</select></label>' +
        '<label class="f">Tarayıcı<select id="hw-br"' + (os ? '' : ' disabled') + '>' + brOpts(os, key) + '</select></label></div><div id="hw-out">' + howtoBody(key) + '</div>', fromLogin ? undefined : 'Ana ekrana ekle');
      const rf = document.getElementById('rs-ref'); if (rf) rf.style.display = 'none';
      document.getElementById('rs-hback').onclick = () => (fromLogin ? drawLogin() : draw());
      const so = document.getElementById('hw-os'), sb = document.getElementById('hw-br'), out = document.getElementById('hw-out');
      so.onchange = () => { os = so.value; sb.innerHTML = brOpts(os, ''); sb.disabled = !os; out.innerHTML = howtoBody(''); };
      sb.onchange = () => { out.innerHTML = howtoBody(sb.value); };
    }
    const addInner = () => (isStandalone() ? '' : instEv
      ? '<button type="button" class="rs-addcard rs-inst" id="rs-inst">' + ico('home', 28, 1.8) + '<span><b>Uygulamayı yükle</b><small>Tek dokunuşla ana ekrana eklenir</small></span><em class="rs-instb">Yükle</em></button><button type="button" class="rs-lnk" id="rs-howto">Yükleme çalışmazsa adımları göster</button>'
      : '<button type="button" class="rs-addcard" id="rs-howto">' + ico('home', 28, 1.8) + '<span><b>Telefonunuza uygulama gibi ekleyin</b><small>' + (detectHowto() ? esc(HOWTO[detectHowto()][0]) + ' için adımlar' : 'Adımları göster') + '</small></span>' + ico('chev', 22) + '</button>');
    const addRow = () => (isStandalone() ? '' : '<button type="button" class="hg-row" id="rs-addrow"><span class="hg-ic t-green">' + ico('install', 22) + '</span><span class="hg-t"><b>Ana ekrana ekle</b><small>' + (instEv ? 'Tek dokunuşla yükleyin' : 'Telefonunuza uygulama gibi ekleyin') + '</small></span>' + ico('chev', 20) + '</button>');
    function bindAdd() {
      const i = document.getElementById('rs-inst'); if (i) i.onclick = () => installNow();
      const h = document.getElementById('rs-howto'); if (h) h.onclick = () => drawHowto(null, true);
      const r = document.getElementById('rs-addrow'); if (r) r.onclick = () => (instEv ? installNow() : drawHowto(null, false));
    }
    refreshAdd = () => {
      const w = document.getElementById('rs-addw'); if (w) w.innerHTML = addInner();
      const r = document.getElementById('rs-addrw'); if (r) r.innerHTML = addRow();
      bindAdd();
    };
    function drawLogin(err, keepU) {
      url = resolveUrl();
      shell('<form id="rs-login" class="rs-form rs-card">' +
        '<label class="f">Kullanıcı adı<input name="u" autocomplete="username" autocapitalize="off" required></label><label class="f">Şifre<input type="password" name="p" autocomplete="current-password" required></label>' +
        '<label class="rs-rem"><input type="checkbox" name="rem" checked> Beni hatırla</label>' +
        (err || !url ? '<p class="rs-err" role="alert">' + esc(err || ERR.nourl) + '</p>' : '') + '<div class="actions"><button class="btn primary lgb">Giriş yap</button></div></form><div id="rs-addw">' + addInner() + '</div><p class="rs-sub rs-intro">' + esc(INTRO) + '</p>');
      const f = document.getElementById('rs-login'); bindAdd();
      /* tarayıcı otomatik doldurma eski (yanlış) değeri geri getirmesin; yazarken eski içerik silinsin */
      [f.u, f.p].forEach((el) => el.addEventListener('focus', () => { try { el.select(); } catch (e) { /* yoksay */ } }));
      if (keepU) f.u.value = keepU;
      if (err) { f.p.value = ''; setTimeout(() => { if (!f.p.matches(':focus')) f.p.value = ''; }, 400); try { f.p.focus(); } catch (e) { /* yoksay */ } }
      if (url) call(url, { action: 'info' }).then((r) => {
        if (!r || !r.ok || !r.apt) return;
        lsSet('apt.name', r.apt); installMeta();
        const bEl = document.querySelector('.rs-top.rs-lgn b'); if (bEl && !sess) { bEl.textContent = r.apt; document.title = r.apt + ' · Kullanıcı girişi'; }
      });
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!url) return drawLogin(ERR.nourl);
        const btn = f.querySelector('button'); btn.disabled = true; btn.classList.add('busy'); btn.textContent = 'Kontrol ediliyor…';
        const u = norm(f.u.value), v = await verifier(u, f.p.value);
        const r = await call(url, { action: 'login', u, v });
        if (!r.ok || !r.block) return drawLogin(r.ok ? ERR.server : errText(r), f.u.value);
        sess = { token: r.token, user: r.user, block: cleanBlock(r.block), announces: r.announces || (r.announce ? [r.announce] : []), claims: r.claims || [], reqs: r.reqs || [], now: r.now, remember: !!f.rem.checked };
        if (sess.remember) remSave(); else remClear();
        if (r.block.apt) { lsSet('apt.name', r.block.apt); installMeta(); }
        tab = tabsOf(r.block)[0][0]; selFid = ''; panel = null; flash = ''; draw();
      });
    }
    function apply(r) {
      if (r.block) sess.block = cleanBlock(r.block);
      sess.announces = r.announces || (r.announce ? [r.announce] : []); sess.claims = r.claims || sess.claims; sess.reqs = r.reqs || sess.reqs; sess.now = r.now || sess.now;
      if (r.token) sess.token = r.token;
      remSave();
    }
    async function act(body, okMsg) {
      if (busy) return null; busy = true;
      const sb = lastBtn && lastBtn.isConnected ? lastBtn : null, old = sb && sb.textContent;
      if (sb) { sb.classList.add('busy'); sb.disabled = true; if (sb.children.length === 0 && BUSYTXT[sb.id || body.action]) sb.textContent = BUSYTXT[sb.id || body.action]; }
      const r = await call(url, Object.assign({ token: sess.token }, body));
      busy = false;
      if (sb && sb.isConnected) { sb.classList.remove('busy'); sb.disabled = false; sb.textContent = old; }
      if (!r.ok && (r.error === 'session' || r.error === 'off')) { sess = null; remClear(); drawLogin(ERR[r.error]); return null; }
      if (r.ok) { apply(r); flash = okMsg || ''; } else flash = '!' + errText(r);
      return r;
    }
    const annId = (a) => String(a.id || a.text).slice(0, 60);
    const annSeen = () => { try { const v = JSON.parse(lsGet('apt_ann_seen') || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
    function draw() {
      const b0 = sess.block, tabs = tabsOf(b0), us = unitsOf(), cu = curUnit();
      if (cu) selFid = cu.fid;
      const b = cu ? Object.assign({}, b0, { flat: cu.flat, aidat: cu.aidat, katki: cu.katki, ow: !!cu.ow }) : b0;
      if (!tabs.some((t) => t[0] === tab)) tab = tabs[0][0];
      let body;
      if (panel && panel.type === 'claim') body = panelClaim();
      else if (panel && panel.type === 'req') body = panelReq();
      else if (panel && panel.type === 'job') body = panelJob();
      else body = tab === 'aidat' ? viewAidat(b) : tab === 'katki' ? viewKatki(b) : tab === 'isler' ? viewIsler(b) : tab === 'rehber' ? viewRehber(b) : tab === 'ozet' ? viewOzet(b) : tab === 'notlar' ? viewNotlar(b) : tab === 'talep' ? viewTalep() : viewHesap(sess);
      const anl = (sess.announces || []).filter((a) => a && a.text), seen = annSeen();
      const an = anl.map((a) => { const id = annId(a), nw = seen.indexOf(id) < 0; return '<div class="rs-ann' + (nw ? ' new' : '') + '" role="note"><b>Duyuru</b> ' + (nw ? '<span class="rs-newc">Yeni</span> ' : '') + esc(a.text) + (a.at ? ' <small>(' + esc(fmtD(String(a.at).slice(0, 10))) + ')</small>' : '') + (nw ? '<button type="button" class="rs-annok" data-annok="' + esc(id) + '">Okudum</button>' : '') + '</div>'; }).join('');
      const fl = flash ? '<p class="' + (flash[0] === '!' ? 'rs-err' : 'rs-ok') + '" role="status">' + esc(flash[0] === '!' ? flash.slice(1) : flash) + '</p>' : '';
      const showSel = us && us.length > 1 && ['aidat', 'katki', 'talep'].indexOf(tab) >= 0 && !panel, hasDebt = !!((b0.perms || {}).aidat || (b0.perms || {}).katki);
      const sel = showSel ? (hasDebt ? '<div class="dsum"><span>Toplam güncel borç (' + us.length + ' daire)</span><b class="' + (us.reduce((a, x) => a + unitDebt(x), 0) ? 'warn' : '') + '">' + money(us.reduce((a, x) => a + unitDebt(x), 0)) + '</b></div>' : '') +
        '<div class="dsec" role="tablist">' + us.map((x) => '<button type="button" role="tab" data-unit="' + esc(x.fid) + '" class="' + (x.fid === selFid ? 'on' : '') + '">Daire ' + esc(x.flat.no) + (hasDebt ? '<small>' + (x.ow ? 'Ev sahibi · ' : '') + (unitDebt(x) ? 'Borç ' + money(unitDebt(x)) : 'Borç yok') + '</small>' : '') + '</button>').join('') + '</div>' : '';
      const NAV = [['aidat', 'Aidat'], ['katki', 'Katkı payı'], ['isler', 'İşler'], ['talep', 'Talepler'], ['hesap', 'Daha fazla']].filter((t) => tabs.some((x) => x[0] === t[0]));
      const actTab = tab === 'rehber' || tab === 'ozet' || tab === 'notlar' ? 'hesap' : tab;
      const TITLE = { aidat: 'Aidat', katki: 'Katkı payı', isler: 'İşler', talep: 'Talepler', hesap: 'Daha fazla', rehber: 'Daire rehberi', ozet: 'Genel durum', notlar: 'Bina notları' };
      const htitle = panel && panel.type === 'job' ? 'İş açıklaması' : panel && panel.type === 'claim' ? 'Ödeme bildirimi' : panel && panel.type === 'req' ? 'Yeni talep' : TITLE[tab] || '';
      const sub = '<div class="rs-who"><b>' + esc(us ? 'Daire ' + us.map((x) => x.flat.no).join(' + ') : b.flat ? 'Daire ' + b.flat.no + (b.flat.name ? ' · ' + b.flat.name : '') : 'Kullanıcı') + '</b><small>' + (us ? us.length + ' daire · ' : '') + 'Veriler ' + esc(fmtD((b.at || '').slice(0, 10))) + ' tarihli</small></div>';
      const subH = '<div class="rs-who"><b>' + esc(us ? 'Daire ' + us.map((x) => x.flat.no).join(' + ') : b.flat ? 'Daire ' + b.flat.no + (b.flat.name ? ' · ' + b.flat.name : '') : 'Kullanıcı') + '</b><small>' + (us ? us.length + ' daire · ' : '') + 'Kullanıcı adı: ' + esc(sess.user) + '</small></div>';
      shell((panel ? '' : tab === 'hesap' ? subH : sub) + an + (sel ? '<div class="rs-selw">' + sel + '</div>' : '') + fl + '<div class="rs-body">' + body + '</div>' +
        '<nav class="rs-nav" aria-label="Bölümler">' + NAV.map((t) => '<button type="button" data-tab="' + t[0] + '" class="' + (actTab === t[0] ? 'on' : '') + '"' + (actTab === t[0] ? ' aria-current="page"' : '') + '>' + '<i class="rs-ni tn-' + t[0] + '">' + ico(t[0], 22, 2.2) + '</i><span>' + t[1] + '</span></button>').join('') + '</nav>', htitle);
      bindTheme(); bindAdd();
      root.querySelectorAll('[data-annok]').forEach((el) => { el.onclick = () => { const l = annSeen(), ids = (sess.announces || []).map(annId); l.push(el.dataset.annok); lsSet('apt_ann_seen', JSON.stringify(l.filter((x, i, ar) => ar.indexOf(x) === i && ids.indexOf(x) >= 0))); draw(); }; });
      root.querySelectorAll('[data-copy]').forEach((el) => { el.onclick = async () => {
        const v = el.dataset.copy; let ok = false;
        try { await g.navigator.clipboard.writeText(v); ok = true; } catch (e) {
          try { const t = document.createElement('textarea'); t.value = v; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); ok = document.execCommand('copy'); t.remove(); } catch (e2) { ok = false; }
        }
        el.textContent = ok ? 'Kopyalandı ✓' : 'Kopyalanamadı'; setTimeout(() => { el.textContent = 'Kopyala'; }, 1800);
      }; });
      root.querySelectorAll('[data-ifil]').forEach((el) => { el.onclick = () => { ifil = el.dataset.ifil; draw(); }; });
      const outB = document.getElementById('rs-out'); if (outB) outB.onclick = () => { remClear(); sess = null; panel = null; flash = ''; drawLogin(); };
      document.getElementById('rs-ref').onclick = async () => { const r = await act({ action: 'data' }, 'Güncellendi.'); if (r) draw(); };
      root.querySelectorAll('[data-unit]').forEach((el) => { el.onclick = () => { selFid = el.dataset.unit; panel = null; flash = ''; draw(); }; });
      root.querySelectorAll('[data-tab]').forEach((el) => { el.onclick = () => { tab = el.dataset.tab; panel = null; flash = ''; draw(); }; });
      root.querySelectorAll('[data-claim]').forEach((el) => { el.onclick = () => { panel = { type: 'claim', kind: el.dataset.claim, ref: el.dataset.ref, label: el.dataset.label, max: Number(el.dataset.max) }; flash = ''; draw(); }; });
      root.querySelectorAll('[data-job]').forEach((el) => { el.onclick = () => { const q = el.dataset.job.split(':'); panel = { type: 'job', kind: q[0], i: Number(q[1]) }; flash = ''; draw(); g.scrollTo && g.scrollTo(0, 0); }; });
      root.querySelectorAll('[data-newreq]').forEach((el) => { el.onclick = () => { panel = { type: 'req' }; flash = ''; draw(); }; });
      root.querySelectorAll('[data-cancel]').forEach((el) => { el.onclick = () => { panel = null; draw(); }; });
      const fc = document.getElementById('rs-claim');
      if (fc) fc.addEventListener('submit', async (e) => {
        e.preventDefault();
        const amount = APT.store.parseAmount(fc.amount.value);
        if (!(amount > 0)) { flash = '!Tutarı yazın.'; return draw(); }
        const r = await act({ action: 'claim', fid: curFid(), kind: panel.kind, ref: panel.ref, amount, note: fc.note.value }, 'Bildiriminiz yöneticiye iletildi. Onaylanınca ödeme kaydedilir.');
        if (r) { if (r.ok) panel = null; draw(); }
      });
      const fr = document.getElementById('rs-req');
      if (fr) fr.addEventListener('submit', async (e) => {
        e.preventDefault();
        const r = await act({ action: 'req', fid: curFid(), title: fr.title.value, text: fr.text.value }, 'Talebiniz alındı.');
        if (r) { if (r.ok) panel = null; draw(); }
      });
      const fp = document.getElementById('rs-pw');
      if (fp) fp.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (fp.n1.value !== fp.n2.value) { flash = '!Yeni şifreler aynı değil.'; return draw(); }
        if (fp.n1.value.length < 6) { flash = '!Yeni şifre en az 6 karakter olmalı.'; return draw(); }
        const r = await act({ action: 'chpw', v: await verifier(sess.user, fp.o.value), nv: await verifier(sess.user, fp.n1.value) }, 'Şifreniz değiştirildi.');
        if (r) draw();
      });
    }
    async function restore() {
      const o = remGet(); if (!o) return drawLogin();
      url = resolveUrl(); if (!url) return drawLogin();
      shell('<p class="rs-sub">Giriş yapılıyor…</p>');
      const r = await call(url, { action: 'data', token: o.t });
      if (r && r.ok && r.block) {
        sess = { token: r.token || o.t, user: r.user || o.u, block: cleanBlock(r.block), announces: r.announces || [], claims: r.claims || [], reqs: r.reqs || [], now: r.now, remember: true };
        remSave(); if (r.block.apt) { lsSet('apt.name', r.block.apt); installMeta(); }
        tab = tabsOf(r.block)[0][0]; selFid = ''; panel = null; flash = ''; return draw();
      }
      if (r && (r.error === 'session' || r.error === 'off')) remClear();
      drawLogin(r && r.error === 'net' ? ERR.net : '');
    }
    restore();
  }

  const isResidentRoute = () => /^#\/sakin/.test(g.location.hash) || /[?&]sakin(=|&|$)/.test(g.location.search);
  APT.sakin = { genPassword, blockFor, verifier, call, mount, isResidentRoute, norm, idFromUrl, urlFromId, REQ };
})(typeof window !== 'undefined' ? window : globalThis);
