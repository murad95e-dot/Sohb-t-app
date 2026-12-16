# Söhbət — Mesajlaşma Tətbiqi

## Nə var?
- E-poçt (Gmail) ilə qeydiyyat və hər istifadəçiyə ayrıca 6 rəqəmli təsdiq kodu
- Şəxsi və qrup söhbətləri
- Mətn, şəkil, video, səs, sənəd, kontakt göndərmə
- Səsli mesaj (mikrofonla yazma)
- Məkan və canlı məkan paylaşma
- Statuslar (24 saat)
- Profil şəkli, ad, haqqında
- Səsli və görüntülü zəng (WebRTC)
- Dəstək çatı + admin paneli (/admin.html)
- Telefon kontaktlarına giriş (dəstəkləyən brauzerlərdə)

## Quraşdırma

1. Node.js 18+ quraşdır: https://nodejs.org
2. Terminalda bu qovluğa gir və yaz:
   npm install
   npm start
3. Brauzerdə aç: http://localhost:3000
4. İlk açılışda Gmail ünvanını və 16 simvollu tətbiq şifrəsini daxil et.

## Gmail tətbiq şifrəsi
1. Google Hesab → Təhlükəsizlik → İki mərhələli təsdiqləməni aç
2. myaccount.google.com/apppasswords → yeni şifrə yarat
3. 16 simvollu şifrəni quraşdırma ekranına yaz

## Admin panel
- Ünvan: http://localhost:3000/admin.html
- İlkin giriş: admin / admin123
- Dəyişmək üçün config.json faylında adminUser və adminPass sahələrini redaktə et.

## Telefonda zəng üçün
Kamera və mikrofon yalnız HTTPS üzərindən işləyir. Telefonla sınamaq üçün:
npx localtunnel --port 3000
və ya ngrok http 3000
Verdiyi https ünvanını telefondan aç.

## Fayllar
- server.js — API və real vaxt hadisələri
- public/ — interfeys
- data/db.json — bütün məlumatlar (ehtiyat nüsxə üçün kopyala)
- public/uploads/ — göndərilən fayllar
- config.json — Gmail və admin məlumatları (heç kimlə paylaşma)
