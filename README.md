# Apartman Yönetimi (web uygulaması)

Telefonda (iPhone/Android) ve bilgisayarda (Windows/Mac) tarayıcıdan açılan, uygulama gibi yüklenebilen
gelir-gider, aidat ve sakin takip uygulaması. Veriler sizin Google Drive hesabınızdaki uygulamaya özel
gizli klasörde tutulur; başka kimse göremez, Drive'daki diğer dosyalarınıza erişilmez.

Bölümler: Genel, Daireler, Gelir – Gider, İşler, Aidat / Borç (katkı payları dahil),
Raporlar (PDF / yazdır / Excel), Ayarlar (tema, Google Drive, hatırlatma, yönetimi devretme).

## 1) Siteye yükleme (GitHub Pages, ücretsiz)

1. https://github.com adresinde hesap açın (varsa giriş yapın).
2. Sağ üstteki **+ → New repository**. Ad: `apartman`. **Public** seçili kalsın. **Create repository**.
3. Açılan sayfada **uploading an existing file** bağlantısına tıklayın. Bu zip'in içindeki **tüm dosya ve
   klasörleri** (index.html, app.js, icons klasörü vb.) pencereye sürükleyin. **Commit changes**.
4. **Settings → Pages**. *Source*: **Deploy from a branch**, *Branch*: **main** ve **/ (root)** → **Save**.
5. 1–2 dakika sonra adresiniz hazır olur: `https://KULLANICIADINIZ.github.io/apartman/`

Not: Depo herkese açık olur ama içinde hiçbir kişisel veri yoktur (veriler Drive'dadır).

## 2) Google Drive bağlantısı (bir kez yapılır)

1. https://console.cloud.google.com adresinde Google hesabınızla girin.
2. Üstteki proje seçiciden **New project** → ad: `Apartman Yonetimi` → **Create**.
3. **APIs & Services → Library** → "Google Drive API" → **Enable**.
4. **Google Auth Platform** (ya da APIs & Services → OAuth consent screen) → **Get started**:
   uygulama adı `Apartman Yönetimi`, destek e-postası kendi adresiniz, **Audience: External**, iletişim e-postası, onay → **Create**.
5. **Data Access → Add or remove scopes**: şu ikisini ekleyin ve kaydedin:
   `.../auth/drive.appdata` ve `.../auth/userinfo.email`.
6. **Audience → Publish app** (Testing yerine In production). Bu adım, girişin 7 günde bir sona ermesini önler.
   Kullandığımız yetkiler hassas sınıfta olmadığı için Google doğrulaması gerekmez.
7. **Clients → Create client**: *Application type*: **Web application**. *Authorized JavaScript origins* bölümüne
   **yalnızca** `https://KULLANICIADINIZ.github.io` yazın (sonuna `/apartman` eklemeyin). **Create**.
8. Çıkan **Client ID**'yi kopyalayın (`...apps.googleusercontent.com`). Client secret gerekmez.
9. GitHub'da depodaki `config.js` dosyasını açın → kalem simgesi → tırnakların arasına Client ID'yi yapıştırın → **Commit**.

## 3) Telefona / bilgisayara yükleme

- **iPhone:** Safari'de adresi açın → **Paylaş** → **Ana Ekrana Ekle**.
- **Android:** Chrome menüsü → **Ana ekrana ekle / Uygulamayı yükle**.
- **Windows:** Chrome veya Edge adres çubuğundaki **Yükle** simgesi.

Her cihazda ilk açılışta: *Google Drive'dan kayıtlarımı getir* (ya da Ayarlar → Google Drive'a bağlan).

## Notlar

- Drive oturumu yaklaşık 1 saat geçerlidir. Süre dolunca sol alttaki/üstteki durum düğmesi "Eşitle · dokunun"
  der; dokunmanız yeterli. Değişiklikler her zaman önce cihazda saklanır.
- Aynı anda iki cihazda farklı kayıt girseniz bile eşitlerken kayıtlar birleştirilir.
- Hatırlatma: Ayarlar'dan günü seçin; o günden sonra uygulama açılınca borçlu varsa uyarı çıkar. Telefon alarmı için
  Ayarlar → *Takvime ekle* ile tekrarlayan takvim etkinliği oluşturun.
- Yönetici değişirse: Ayarlar → *Devir dosyası oluştur*. Yeni yönetici dosyayı kendi cihazında yükler. Devir dosyası aynı zamanda yedektir.
- Uygulamayı güncellemek için GitHub'da dosyaların üzerine yazın; yeni sürüm uygulamayı iki kez açınca devreye girer.


## Sakin girişi
Sakin girişi ücretsiz bir Google Apps Script sunucusuyla çalışır. Ayarlar → Kullanıcılar → **Sunucuyu kur** adımlarını izleyin (kod `server/Code.gs`, yönetici anahtarı otomatik doldurulur). Sunucu bağlanınca veriler kendiliğinden gönderilir; sakinler `…/#/sakin/<kod>` adresinden girer. Sakin şifresini kendisi değiştirebilir, ödeme bildirimi ve talep gönderebilir; yönetici **Bekleyenler** ekranından onaylar/reddeder, talebi işe dönüştürür. Yeni bildirim ve taleplerde yöneticiye e-posta gider. Duyurular Kullanıcılar sekmesinden yayınlanır. Şifreler sunucuya düz metin gitmez (tarayıcıda PBKDF2 ile türetilen doğrulayıcı gönderilir), 5 hatalı denemede hesap 15 dakika kilitlenir.
