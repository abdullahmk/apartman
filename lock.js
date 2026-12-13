/* Yönetici paneli kilidi: şifre bu cihazda tuzlu PBKDF2 özeti olarak saklanır (şifrenin kendisi saklanmaz).
   Sakin ekranı (#/sakin) kilitlenmez. Unutulursa, bağlı Google hesabıyla giriş yapılarak kilit kaldırılır. */
(function (global) {
  'use strict';
  const APT = (global.APT = global.APT || {});
  const LS = 'apt_lock', FAIL = 'apt_lockfail';
  const WAIT = 'apt_lock_wait'; /* saniye: arka planda bu süreden uzun kalınca tekrar kilitlenir; -1 = yalnızca uygulama açılırken */
  const getWait = () => { try { const v = global.localStorage.getItem(WAIT); return v === null ? 60 : Number(v); } catch (e) { return 60; } };
  const setWait = (s) => { try { global.localStorage.setItem(WAIT, String(Number(s))); } catch (e) { /* önemsiz */ } };
  const enc = new TextEncoder(), subtle = global.crypto && global.crypto.subtle;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const b64 = (buf) => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const get = () => { try { return JSON.parse(global.localStorage.getItem(LS)) || null; } catch (e) { return null; } };
  const enabled = () => !!get();
  let locked = false, hiddenAt = 0;

  async function hash(pw, saltB64) {
    const base = await subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
    return b64(await subtle.deriveBits({ name: 'PBKDF2', salt: unb64(saltB64), iterations: 150000, hash: 'SHA-256' }, base, 256));
  }
  async function setPassword(pw) {
    const salt = b64(global.crypto.getRandomValues(new Uint8Array(16)));
    const email = (APT.drive && APT.drive._info && APT.drive._info().email) || '';
    global.localStorage.setItem(LS, JSON.stringify({ v: 1, s: salt, h: await hash(pw, salt), e: email }));
  }
  async function check(pw) {
    const o = get(); if (!o) return true;
    const h = await hash(pw, o.s); let d = h.length ^ o.h.length;
    for (let i = 0; i < h.length; i++) d |= h.charCodeAt(i) ^ (o.h.charCodeAt(i) || 0);
    return d === 0;
  }
  const clear = () => { try { global.localStorage.removeItem(LS); global.sessionStorage.removeItem(FAIL); } catch (e) { /* önemsiz */ } };
  const failGet = () => { try { return JSON.parse(global.sessionStorage.getItem(FAIL)) || { n: 0, until: 0 }; } catch (e) { return { n: 0, until: 0 }; } };
  const failSet = (o) => { try { global.sessionStorage.setItem(FAIL, JSON.stringify(o)); } catch (e) { /* önemsiz */ } };

  /* ---- kilit ekranı ---- */
  function root() { let r = document.getElementById('lock-root'); if (!r) { r = document.createElement('div'); r.id = 'lock-root'; document.body.appendChild(r); } return r; }
  function show(onUnlock) {
    if (!enabled() || locked) return;
    locked = true; document.documentElement.classList.add('locked');
    try { if (APT.app && APT.app.closeModal) APT.app.closeModal(); } catch (e) { /* önemsiz */ }
    const apt = (APT.store && APT.store.get && APT.store.get().settings && APT.store.get().settings.apartmentName) || 'Apartman Yönetimi';
    const r = root();
    r.innerHTML = '<div class="lk-box"><div class="lk-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg></div>' +
      '<h1>' + esc(apt) + '</h1><p class="lk-sub">Yönetici paneli</p>' +
      '<form id="lk-form" autocomplete="off"><label class="lk-f">Şifre<input id="lk-pw" type="password" autocomplete="current-password" autofocus></label>' +
      '<p class="lk-err" id="lk-err" role="alert"></p><button class="lk-btn" id="lk-go">Giriş</button></form>' +
      '<button type="button" class="lk-link" id="lk-forgot">Şifremi unuttum</button></div>';
    const pw = document.getElementById('lk-pw'), err = document.getElementById('lk-err'), go = document.getElementById('lk-go');
    const unlock = () => { locked = false; document.documentElement.classList.remove('locked'); r.innerHTML = ''; if (onUnlock) onUnlock(); else if (APT.app) APT.app.render(); };
    setTimeout(() => { try { pw.focus(); } catch (e) { /* önemsiz */ } }, 50);
    document.getElementById('lk-form').onsubmit = async (e) => {
      e.preventDefault();
      const f = failGet(), now = Date.now();
      if (f.until > now) { err.textContent = Math.ceil((f.until - now) / 1000) + ' saniye sonra tekrar deneyin.'; return; }
      if (!pw.value) return;
      go.disabled = true;
      try {
        if (await check(pw.value)) { failSet({ n: 0, until: 0 }); unlock(); return; }
      } catch (x) { err.textContent = 'Şifre denetlenemedi.'; go.disabled = false; return; }
      const n = f.n + 1; failSet({ n, until: n >= 5 ? now + 30000 : 0 });
      err.textContent = n >= 5 ? 'Çok fazla yanlış deneme. 30 saniye bekleyin.' : 'Şifre yanlış.';
      pw.value = ''; go.disabled = false; pw.focus();
    };
    document.getElementById('lk-forgot').onclick = async () => {
      const o = get(), D = APT.drive;
      const want = (o && o.e) || '';
      if (!want || !D || !D.configured()) { err.textContent = 'Bu cihazda şifre belirlenirken Google Drive bağlı değildi; sıfırlanamıyor. Şifreyi biliyorsanız girin.'; return; }
      if (!global.confirm('Google hesabınızla (' + want + ') giriş yapılırsa kilit kaldırılır. Devam edilsin mi?')) return;
      err.textContent = 'Google hesabı doğrulanıyor…';
      try {
        const email = await D.proveAccount();
        if (String(email).toLowerCase() !== want.toLowerCase()) { err.textContent = 'Bu hesap kayıtlı hesapla aynı değil (' + email + ').'; return; }
        clear(); unlock();
        if (APT.app && APT.app.toast) APT.app.toast('Kilit kaldırıldı. Ayarlar > Genel bölümünden yeni şifre belirleyebilirsiniz.');
      } catch (x) { err.textContent = (x && x.message) || 'Google girişi yapılamadı.'; }
    };
  }

  /* ---- ayarlar için küçük pencere (kur / değiştir / kapat) ---- */
  function dialog(kind, done) {
    const t = { set: 'Uygulama kilidi kur', change: 'Şifreyi değiştir', off: 'Kilidi kapat' }[kind];
    const cur = kind !== 'set', nw = kind !== 'off';
    const r = document.createElement('div'); r.className = 'lk-dlg';
    r.innerHTML = '<form class="lk-card" autocomplete="off"><h2>' + t + '</h2>' +
      (cur ? '<label class="lk-f">Mevcut şifre<input name="o" type="password" autocomplete="current-password" required></label>' : '') +
      (nw ? '<label class="lk-f">Yeni şifre (en az 6 karakter)<input name="n1" type="password" autocomplete="new-password" minlength="6" required></label><label class="lk-f">Yeni şifre (tekrar)<input name="n2" type="password" autocomplete="new-password" minlength="6" required></label>' : '') +
      '<p class="lk-err" role="alert"></p><div class="lk-act"><button type="button" class="lk-btn ghost" data-x>Vazgeç</button><button class="lk-btn">' + (kind === 'off' ? 'Kilidi kapat' : 'Kaydet') + '</button></div></form>';
    document.body.appendChild(r);
    const f = r.querySelector('form'), err = r.querySelector('.lk-err'), close = () => r.remove();
    r.querySelector('[data-x]').onclick = close;
    setTimeout(() => { const i = f.querySelector('input'); if (i) i.focus(); }, 50);
    f.onsubmit = async (e) => {
      e.preventDefault(); err.textContent = '';
      try {
        if (cur && !(await check(f.o.value))) { err.textContent = 'Mevcut şifre yanlış.'; return; }
        if (nw) {
          if (f.n1.value.length < 6) { err.textContent = 'Şifre en az 6 karakter olmalı.'; return; }
          if (f.n1.value !== f.n2.value) { err.textContent = 'Yeni şifreler aynı değil.'; return; }
          await setPassword(f.n1.value);
        } else clear();
        close(); if (done) done(kind);
      } catch (x) { err.textContent = 'Kaydedilemedi.'; }
    };
  }

  /* arka plandan uzun süre sonra dönülünce tekrar kilitle */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    const w = getWait();
    if (hiddenAt && w >= 0 && Date.now() - hiddenAt >= w * 1000) show();
    hiddenAt = 0;
  });

  APT.lock = { enabled, show, dialog, getWait, setWait, isLocked: () => locked, _check: check, _set: setPassword, _clear: clear };
})(typeof window !== 'undefined' ? window : globalThis);
