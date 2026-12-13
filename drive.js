/* Google Drive eşitlemesi (uygulamaya özel gizli klasör: appDataFolder) */
(function (global) {
  'use strict';
  const APT = (global.APT = global.APT || {});
  const S = () => APT.store;
  const FILE_NAME = 'apartman-data.json';
  const SCOPE = 'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/userinfo.email';
  const LS = 'apt_drive';
  let token = null, tokenExp = 0, timer = null, busy = false;

  const info = () => { try { return JSON.parse(global.localStorage.getItem(LS)) || {}; } catch (e) { return {}; } };
  const setInfo = (o) => global.localStorage.setItem(LS, JSON.stringify(o));
  const configured = () => !!(global.APP_CONFIG && global.APP_CONFIG.GOOGLE_CLIENT_ID);
  const tokenValid = () => !!token && Date.now() < tokenExp;
  const state = () => ({ configured: configured(), email: info().email || '', tokenValid: tokenValid(), busy });

  function loadGis() {
    return new Promise((res, rej) => {
      if (global.google && global.google.accounts && global.google.accounts.oauth2) return res();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = () => res();
      s.onerror = () => rej(new Error('Google giriş betiği yüklenemedi (internet bağlantısını kontrol edin).'));
      document.head.appendChild(s);
    });
  }
  function requestToken(opts) {
    if (!configured()) return Promise.reject(new Error('Google istemci kimliği (Client ID) config.js dosyasına yazılmamış.'));
    return loadGis().then(() => new Promise((resolve, reject) => {
      const client = global.google.accounts.oauth2.initTokenClient({
        client_id: global.APP_CONFIG.GOOGLE_CLIENT_ID,
        scope: SCOPE,
        callback: (r) => {
          if (r.error) return reject(new Error(r.error_description || r.error));
          token = r.access_token;
          tokenExp = Date.now() + ((Number(r.expires_in) || 3600) - 60) * 1000;
          resolve(token);
        },
        error_callback: (e) => reject(new Error(e && e.type === 'popup_closed' ? 'Giriş penceresi kapatıldı.' : (e && e.type) || 'Giriş başarısız.')),
      });
      client.requestAccessToken(opts || { prompt: '' });
    }));
  }
  async function ensureToken(interactive) {
    if (tokenValid()) return token;
    if (!interactive) throw new Error('NEEDS_LOGIN');
    const hint = info().email;
    await requestToken(hint ? { prompt: '', hint } : { prompt: '' });
    return token;
  }
  async function api(url, opts) {
    opts = opts || {};
    const r = await fetch(url, Object.assign({}, opts, { headers: Object.assign({}, opts.headers || {}, { Authorization: 'Bearer ' + token }) }));
    if (r.status === 401) { token = null; throw new Error('NEEDS_LOGIN'); }
    if (!r.ok) throw new Error('Drive hatası (' + r.status + ')');
    return r;
  }
  async function fetchEmail() {
    const r = await api('https://www.googleapis.com/oauth2/v3/userinfo');
    const j = await r.json();
    return j.email || '';
  }
  async function findFile() {
    const q = encodeURIComponent("name='" + FILE_NAME + "' and 'appDataFolder' in parents and trashed=false");
    const r = await api('https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=' + q + '&fields=files(id,modifiedTime)&pageSize=10');
    const j = await r.json();
    return (j.files && j.files[0]) || null;
  }
  async function download(id) {
    const r = await api('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media');
    return r.json();
  }
  async function create(data) {
    const b = 'aptb' + Date.now();
    const body = '--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'] }) + '\r\n--' + b +
      '\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(data) + '\r\n--' + b + '--';
    const r = await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
      method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body,
    });
    return (await r.json()).id;
  }
  async function update(id, data) {
    await api('https://www.googleapis.com/upload/drive/v3/files/' + id + '?uploadType=media', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
  }

  /* Bağlan: ilk kez izin ver, e-postayı kaydet */
  async function connect(selectAccount) {
    await requestToken({ prompt: selectAccount ? 'select_account' : 'consent' });
    const email = await fetchEmail();
    const prev = info().email;
    setInfo({ email });
    return { email, changed: !!prev && prev !== email };
  }
  /* Kilit sıfırlama için: Google hesabını doğrulatır, kayıtlı hesabın aynısı mı döner */
  async function proveAccount() {
    await requestToken({ prompt: 'select_account' });
    return fetchEmail();
  }
  function disconnect() {
    try { if (token && global.google && global.google.accounts) global.google.accounts.oauth2.revoke(token, () => {}); } catch (e) { /* önemsiz */ }
    token = null; tokenExp = 0;
    setInfo({});
  }
  /* Hesapta kayıtlı veri var mı? (hesap değiştirirken kullanılır) */
  async function peek() {
    await ensureToken(true);
    const f = await findFile();
    return f ? { exists: true, data: await download(f.id) } : { exists: false };
  }
  /* Eşitle: uzak veriyle birleştir, sonucu geri yaz */
  async function sync(opts) {
    opts = opts || {};
    if (busy) return { status: 'busy' };
    busy = true;
    try {
      await ensureToken(!!opts.interactive);
      if (!info().email) setInfo({ email: await fetchEmail() });
      const store = S();
      const file = await findFile();
      const rev0 = store.revision();
      if (!file) {
        await create(store.serialize());
        store.markSynced(store.revision() !== rev0);
        return { status: 'created' };
      }
      if (store.meta().forceOverwrite) {
        await update(file.id, store.serialize());
        store.markSynced(store.revision() !== rev0);
        return { status: 'overwritten' };
      }
      const remote = await download(file.id);
      // indirme sırasında yapılan değişiklikler kaybolmasın: birleştirmeyi şu anki verilerle yap
      const merged = store.merge(store.serialize(), remote);
      const rev1 = store.revision();
      store.replaceData(merged);
      await update(file.id, merged);
      store.markSynced(store.revision() !== rev1);
      return { status: 'merged' };
    } finally {
      busy = false;
    }
  }
  function schedule(cb) {
    clearTimeout(timer);
    timer = setTimeout(() => { if (tokenValid() && S().meta().dirty) sync({ interactive: false }).then(() => cb && cb(null), (e) => cb && cb(e)); }, 4000);
  }

  APT.drive = { state, proveAccount, connect, disconnect, peek, sync, schedule, configured, tokenValid, _info: info };
})(typeof window !== 'undefined' ? window : globalThis);
