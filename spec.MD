# Technical Specification & Single Source of Truth (SSOT)
**Project:** Website Sales Toyota Tunas Kiaracondong Bandung  
**Sales:** Tama Tunas Toyota (`6287817305398`)  
**Dealer:** Tunas Toyota Kiaracondong  

## 1. Architecture Overview
Showroom publik tetap memakai HTML5, CSS responsif, ES Modules, dan data lokal sebagai Single Source of Truth. Alur ulasan menggunakan Cloudflare Pages Functions dengan D1 untuk antrean/moderasi dan R2 untuk foto; fitur tersebut hanya aktif jika binding dan kredensial layanan tersedia.

## 2. File Directory
- `data/site.config.js`: Mengatur konfigurasi profil sales, alamat Google Maps, carousel unit, asset, dan link sumber resmi.
- `data/pricelist.json`: Database lengkap OTR seluruh tipe mobil Toyota 2026 dengan kolom `col1`/`col2` dan metadata fitur Zenix.
- `data/official-specifications.json`: Spesifikasi teknis resmi Toyota Astra Motor yang diverifikasi dari halaman produk; tidak berisi harga atau promo.
- `index.html`: UI showroom responsif dengan carousel unit, pricelist, navigasi same-tab, link WhatsApp, dan link Google Maps.
- `spec.html`, `spec.js`, `spec.css`: Halaman spesifikasi internal tanpa gambar; data teknis dirender dari dataset terverifikasi lokal.
- `about.html`, `about.css`, `about.js`: Halaman About Us, hak cipta, disclaimer, kontak WhatsApp, dan informasi privasi ulasan.
- `reviews.js`: Memuat ulasan yang disetujui dan mengirim form ulasan dengan persetujuan, Turnstile, serta unggahan foto opsional.
- `admin.html`, `admin.css`, `admin.js`: Antarmuka antrean moderasi; endpoint API tetap memverifikasi Cloudflare Access JWT.
- `functions/`: Pages Functions untuk konfigurasi/penayangan/pengiriman ulasan, unggahan foto, dan moderasi admin.
- `migrations/0001_reviews.sql`: Skema D1 untuk ulasan, foto, rate limit, dan audit moderasi.
- `wrangler.local.jsonc`, `scripts/dev-local.mjs`: Binding dan server lokal; helper memakai asset staging temporer agar `.dev.vars` dan source repo tidak menjadi asset publik.
- `package.json`, `package-lock.json`, `scripts/check.mjs`, `tests/`: Tooling, validasi statis, dan pengujian keamanan terfokus.
- `COPYRIGHT.md`: Catatan hak cipta, lisensi internal yang disarankan, disclaimer komersial, atribusi, dan prosedur koreksi miskomunikasi.
- `assets/`: Asset lokal kendaraan yang dipakai carousel. Hotspot sudah dinonaktifkan dan tidak menjadi dependency UI.

## 3. Data Schema & Coordinates
- **Gril Radar/TSS:** `{ top: "52%", left: "72%" }`
- **Velg Roda Depan:** `{ top: "72%", left: "64%" }`
- **Spion BSM:** `{ top: "40%", left: "40%" }`
- **Panoramic Sunroof:** `{ top: "25%", left: "45%" }`

Koordinat hotspot ditentukan per asset hero dan disimpan langsung pada object unit di `data/site.config.js`, sehingga perpindahan slide tidak memakai titik sentuh dari gambar lain.

## 5. Interactive Asset Gallery
Carousel utama kini memakai hero asset lokal dari 11 folder upload: Calya, Avanza, Veloz Hybrid EV, Innova, Zenix Gasoline, Zenix Hybrid EV, Voxy, Alphard XE, Alphard XE Hybrid EV, Alphard Hybrid EV, dan Vellfire Hybrid EV.

Carousel mendukung tombol panah, dot navigation, keyboard Arrow Left/Right, dan swipe pada perangkat touch. Setiap perpindahan memperbarui gambar, judul model singkat, tag, harga OTR termurah dari `data/pricelist.json`, dan CTA WhatsApp ke tipe tertinggi.

## 6. Official Specifications Source
Spesifikasi teknis yang berhasil diverifikasi disimpan di `data/official-specifications.json` dari halaman resmi:
- `product/kijang-innova-zenix-hybrid-ev#specs`
- `product/veloz-hybrid-ev#specs`
- `product/calya#specs`

Endpoint listing lama `/product/` saat verifikasi mengembalikan halaman 404. Agya juga tidak tersedia sebagai halaman produk aktif pada menu Models saat pengambilan data, sehingga dicatat sebagai unavailable dan tidak diisi dengan data perkiraan.

Crawler katalog juga menemukan 11 halaman unit aktif dan menyimpannya pada field `officialCatalogPages`. Semua URL tersebut menjadi sumber resmi untuk penambahan spesifikasi ketika asset baru ditambahkan; harga tidak disalin ke database spesifikasi.

## 7. Content & Launch Notes
- Halaman utama memakai asset lokal yang disediakan project dan visual original; tidak menyalin kode, layout identik, logo, atau asset proprietary dari situs Toyota Astra Motor.
- Harga hanya bersumber dari `data/pricelist.json`, bukan dari situs resmi Toyota Astra Motor. Jika suatu unit belum memiliki entry di pricelist, UI menampilkan `Hubungi untuk OTR`.
- UI menampilkan catatan diplomatis bahwa data dapat berubah selama maintenance dan pengguna diarahkan untuk konfirmasi melalui WhatsApp.
- Footer menyediakan link ke halaman `about.html` yang menjelaskan identitas sales/dealer, batasan informasi komersial, dan link ke `COPYRIGHT.md`.
- Sebelum launch, host wajib menyediakan HTTPS dan response headers `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, serta `Referrer-Policy`.

## 4. Dealer Location Data
- **Alamat:** Jl. Ibrahim Adjie No.47, Kb. Kangkung, Kec. Kiaracondong, Kota Bandung, Jawa Barat 40272
- **Maps Link:** `https://maps.google.com/?cid=8670978462842920528`

## 8. Copyright & Content Rights
- Status hak cipta asset: **belum dianggap cleared secara legal**. Nama folder dan metadata asset mengindikasikan asset terkait halaman produk Toyota; sebelum publikasi komersial, pastikan ada izin penggunaan, lisensi, atau mandat tertulis dari pemilik asset.
- Asset lokal hanya boleh dipakai untuk konteks unit yang sesuai. Jangan menambah logo, foto, copywriting, layout, atau kode proprietary dari Toyota/Tunas tanpa hak penggunaan yang sah.
- Data teknis di `data/official-specifications.json` menyimpan sumber URL resmi dan tanggal capture. Cantumkan atribusi/sumber sesuai izin; jangan mengklaim website ini sebagai situs resmi Toyota Astra Motor.
- Harga dan promo adalah data sales/dealer di `data/pricelist.json`, bukan salinan harga dari situs Toyota. Verifikasi ulang sebelum publikasi.

## 9. Security Readiness Audit
**Status kode lokal: PASS WITH DEPLOYMENT CONDITIONS** (2026-11-20). Ini bukan penetration test atau konfirmasi konfigurasi produksi.

- Permukaan UI tidak memakai `eval`, `new Function`, `document.write`, `localStorage`, atau inline event handler. Nilai katalog di-escape; konten ulasan dibuat melalui `textContent`.
- Meta CSP membatasi resource yang diperlukan; `frame-ancestors 'none'` hanya dikirim melalui HTTP header karena tidak berlaku pada meta CSP. `_headers` juga mengirim `X-Content-Type-Options`, `Referrer-Policy`, dan `Permissions-Policy`.
- API tulis memerlukan same-origin, ukuran body dibatasi, Turnstile diverifikasi server-side untuk action/hostname yang diharapkan, dan rate limit memakai hash IP.
- API admin memverifikasi tanda tangan RS256 Cloudflare Access, issuer, audience, masa berlaku, serta allowlist email. Foto pending hanya dapat dibaca admin; endpoint publik hanya menyajikan foto dari ulasan approved.
- Produksi wajib membatasi `/admin.html` dan `/api/admin/*` dengan Cloudflare Access, mengonfigurasi HTTPS, Pages bindings/secrets, domain Turnstile, dan email admin. Robots disallow bukan kontrol akses.
- Belum ada Access/D1/R2/Turnstile production binding atau kredensial yang dikonfigurasi. Status ini tidak mengizinkan klaim bahwa fitur sudah aktif di production.
- Status hak penggunaan asset kendaraan masih belum cleared secara legal; verifikasi lisensi tetap menjadi syarat publikasi komersial.

## 10. Efficiency & Integrity Audit
**Status: PASS untuk pemeriksaan lokal; OPTIMIZATION RECOMMENDED**.

- Gate lokal: `npm run check` memeriksa modul JavaScript, dataset JSON, path asset, dan konsistensi identitas dealer; `npm test` menjalankan pengujian auth, upload-token, sanitasi foto, Turnstile, body-size, dan origin.
- Semua 11 asset carousel yang direferensikan konfigurasi tersedia.
- Dataset pricelist dan spesifikasi memiliki isi yang dapat dirender; halaman fallback tersedia saat fetch gagal.
- Footprint asset saat audit sekitar 33 MB dan 582 file. Untuk produksi dengan trafik besar, lakukan kompresi/resizing gambar, lazy-loading asset nonaktif, dan cache immutable berdasarkan hash.
- Halaman showroom tidak memerlukan build step. Endpoint review memerlukan Cloudflare Pages Functions, D1, dan R2. Wrangler adalah dev dependency dan memerlukan Node.js `>=22.12.0`.
- Browser check lokal mencakup viewport 320, 360, 390, 430, 768, 1024, 1366, dan 1440px serta alur pencarian/filter, carousel, halaman spesifikasi/About, CTA WhatsApp, dan empty state ulasan.
- Deployment statis tanpa konfigurasi Functions tidak mengaktifkan pengiriman atau moderasi ulasan; API tetap fail-closed saat binding/secret tidak tersedia.

## 11. Spec-Driven Maintenance Workflow
1. Tulis perubahan yang diinginkan di file ini sebelum mengubah UI/data.
2. Tentukan SSOT yang berwenang: profil/link/carousel di `data/site.config.js`, harga di `data/pricelist.json`, spesifikasi di `data/official-specifications.json`.
3. Ubah implementasi sekecil mungkin dan pertahankan kontrak URL, ID DOM, CSP, serta escaping.
4. Jalankan release gate:
	- `npm run check`, `npm test`, dan `npm audit`
	- verifikasi seluruh path asset dan kedua dataset JSON
	- uji migration lokal dengan `npm run db:migrate:local`, lalu jalankan `npm run dev`
	- uji keyboard, touch, fungsi search/budget, alur halaman, dan delapan viewport di browser
5. Perbarui bagian ini jika struktur, sumber data, asset, hak penggunaan, atau kebijakan keamanan berubah.
6. Jangan menyatakan release aman jika status hak cipta asset belum diverifikasi oleh pemilik/penanggung jawab proyek.

## 12. Commercial Copyright Deliverables
- Dokumen operasional hak cipta berada di `COPYRIGHT.md` dan menggunakan status **All Rights Reserved / Proprietary** sebagai default untuk kode, desain, dan copywriting original.
- Dokumen membedakan karya original website dari asset, merek, logo, foto, dan data pihak ketiga. Asset pihak ketiga tidak boleh dipublikasikan komersial tanpa izin, lisensi, atau mandat tertulis.
- Link About Us di footer wajib mengarah ke `about.html`, yang mempertahankan disclaimer harga, promo, spesifikasi, ketersediaan, dan syarat pembelian agar tidak terjadi miskomunikasi informasi.
- Setiap laporan hak, koreksi, atau permintaan penghapusan harus dicatat bersama URL/file, waktu, bukti, keputusan, dan hasil verifikasi.
- `COPYRIGHT.md` adalah dokumen operasional, bukan nasihat hukum. Tinjauan penasihat hukum tetap diperlukan untuk kampanye komersial, penggunaan merek, lisensi foto, privasi, dan perlindungan konsumen.

## 13. CTA Design Research & Approved Refinements

### 13.1 Research Scope
- Referensi penelitian: `https://tunastoyota-bandung.com/`
- Sumber diperiksa: markup publik, data konfigurasi tersemat, navigasi, CTA WhatsApp, dan halaman responsif.
- Batas penelitian: konten dinamis setelah JavaScript tidak seluruhnya dapat dirender oleh pengambil halaman statis; detail interaksi dan screenshot desktop/mobile yang tidak terverifikasi tidak diasumsikan.
- Audit proyek: static HTML5, CSS responsif, ES Modules, tanpa build step atau backend. Sumber data tunggal berada di `data/site.config.js`, `data/pricelist.json`, dan `data/official-specifications.json`.

### 13.2 Observed Reference Patterns
- Navigasi desktop menempatkan CTA "Hubungi Kami" sebagai aksi berwarna dengan bentuk pill.
- CTA WhatsApp tersedia sebagai tombol utama, tautan umum, dan elemen mengambang bulat berwarna hijau dengan ikon WhatsApp.
- CTA produk memakai formulasi inquiry yang mengarah ke WhatsApp dan disertai pesan otomatis.
- CTA mobile memakai bar tetap untuk akses WhatsApp dan navigasi ke daftar harga.
- Warna Toyota merah dan hijau WhatsApp dipakai sebagai aksen konversi; pola akses WhatsApp lebih konsisten daripada variasi CTA.

### 13.3 Existing Project Comparison
| Component | Existing implementation | Recommended decision | Risk |
|---|---|---|---|
| Primary unit CTA | Tombol penuh "Minta simulasi & promo" berbasis data unit | Tetap tidak mengubah fungsi atau destinasi | Low |
| Header WhatsApp | "Hubungi Tama" pada header desktop/mobile | Jelaskan sebagai "Hubungi via WhatsApp" dan sediakan ikon kompak di layar sangat kecil | Low |
| Floating WhatsApp | Tautan footer dengan label WhatsApp Tama | Dipertahankan; tidak dibuat ganda | Low |
| Mobile bar | Akses WhatsApp umum dan anchor Pricelist yang tetap | Dipertahankan; tidak ditambahkan komponen baru | Low |
| Card kredit | CTA "Hitung DP / Simulasi Kredit" | Gunakan microcopy "Hitung DP & Cicilan" yang lebih ringkas | Low |

### 13.4 Approved Design Decisions
- Tidak mengadopsi palet merah/putih dari situs referensi.
- Tidak memigrasikan struktur navigasi atau memperkenalkan SPA.
- Tidak menggandakan CTA WhatsApp atau membuat floating button baru.
- Meningkatkan kejelasan CTA dengan perubahan teks dan feedback hover/focus yang terbatas.
- CTA kartu dan header tetap memakai link WhatsApp yang ada serta data situs konfigurasi.

### 13.5 Implementation Scope
- `index.html`: label header WhatsApp dan atribut aksesibilitas ikon panah.
- `app.js`: microcopy CTA kredit pada kartu varian dan aria-label yang sesuai.
- `styles.css`: hover/focus CTA header dan kartu, serta kompaksi header CTA menjadi tombol lingkaran pada lebar maksimum 480px.
- Tidak mengubah `data/`, aset, rute, navigasi, logic harga, generator WhatsApp, atau struktur layout.

### 13.6 Change Log
- 2026-11-20 | `index.html` | Header WhatsApp CTA | Mengubah label menjadi "Hubungi via WhatsApp" sambil mempertahankan struktur, link, dan target | Memperjelas tujuan aksi WhatsApp | Reversible
- 2026-11-20 | `app.js` | Card credit CTA | Mengubah microcopy menjadi "Hitung DP & Cicilan" dan memperbarui aria-label | Memperpendek dan memperjelas call-to-action kredit | Link dan data tidak berubah
- 2026-11-20 | `styles.css` | Header/card CTA | Menambah hover, keyboard focus, dan kompaksi header 480px; tidak mengubah layout global | Meningkatkan affordance dan akses mobile | Perubahan terbatas pada selector CTA
- 2026-11-20 | `spec.MD` | Documentation | Mencatat hasil riset, keputusan, scope, dan validasi implementation | Menjaga spesifikasi tetap sinkron | Tidak mengubah spesifikasi teknis lain

### 13.7 Validation Results
- 2026-11-20: `node --experimental-default-type=module --check app.js` dan `spec.js` lulus.

## 14. Visual Refinement — Clean Premium Automotive Editorial

### 14.1 Audit Before Refinement
- Fokus halaman utama kurang jelas karena showcase memuat status/label dan elemen overlay yang berulang, sementara catatan hero mengulang disclaimer OTR di bagian lain.
- Foto pertama showcase menampilkan area bagasi, bukan tampilan kendaraan. Database lokal masih menyimpan path tersebut; perubahan gambar presentasi tidak menulis ulang database.
- Warna aksen dekoratif, shadow, dan treatment kartu cukup kuat sehingga bersaing dengan harga dan kendaraan. CTA kartu kredit belum memiliki hirarki kontras yang setara dengan aksi WhatsApp utama.
- Halaman About dan spesifikasi menumpuk aturan CSS terang/gelap yang saling menimpa. Dashboard moderasi juga perlu dibedakan sebagai antarmuka kerja, bukan halaman promosi.
- Pemeriksaan visual responsive menyoroti pentingnya komposisi hero pada layar kecil, CTA mobile yang tidak menutupi konten, dan ruang terpisah untuk gambar serta informasi.

### 14.2 Before / After Decisions
| Area | Sebelum | Sesudah |
|---|---|---|
| Design system | Aksen emas/warna tambahan, beberapa bayangan dan latar kartu yang kontras | Navy, merah CTA, off-white, silver, dua font, radius konsisten dan shadow minimal |
| Hero/showcase | Catatan berulang, label/caption dekoratif, gambar pertama berupa foto bagasi | Copy diringkas, overlay non-esensial dihapus, gambar kendaraan samping dari asset yang sudah ada; data unit dan harga tetap tidak berubah |
| Header dan CTA kontak | Tombol WhatsApp bercampur dengan treatment navigasi biasa | Tombol merah yang jelas, label WA kompak di layar sempit, CTA footer/mobile mengikuti hierarki yang sama |
| Unit card dan kredit | Informasi harga dan aksi inquiry kurang terpisah | Harga memiliki pemisah sederhana; CTA WhatsApp merah penuh menjadi aksi utama dan link spesifikasi menjadi aksi sekunder |
| About dan spesifikasi | Aturan warna/tema bertumpuk serta panel berornamen | Satu tema terang, kartu netral, tabel spesifikasi terbaca, dan CTA kontak yang wajar |
| Admin | Panel dan shadow menyerupai halaman pemasaran | Form, ringkasan, filter, dan antrean dirapikan sebagai dashboard ringan; autentikasi/API tidak diubah |

### 14.3 Components, Assets, and Files
- Komponen yang dirapikan: ticker/header, showcase dan kontrol carousel, filter dan kartu katalog, ringkasan kredit, panel konsultasi, promo aktif dari API (jika ada), ulasan, catatan OTR, footer/kontak, mobile bar, About, spesifikasi, dan dashboard admin.
- Asset yang ditampilkan sebagai foto hero: `assets/wwwtoyotaastracoid_product_kijang-innova-zenix-hybrid-ev/ungDNqMlv9cy85ECTT1uNuK5tsjC10Kv3gIxdXEf.jpg` (asset yang sudah ada). Untuk kompatibilitas data lama, hanya path hero Zenix lama yang dipetakan ke asset konfigurasi; nilai katalog D1, harga, daftar kendaraan, dan fungsi pengelolaan admin tidak ditulis ulang.
- File visual/komponen yang diperbarui: `index.html`, `styles.css`, `app.js`, `data/site.config.js`, `about.html`, `about.css`, `spec.html`, `spec.css`, `admin.css`, dan `spec.MD`.
- Tidak ada asset yang dihapus atau diedit. Foto produk Toyota masih memerlukan clearance lisensi sesuai catatan hak cipta di atas.

### 14.4 Responsive and Functional Validation
- Perbandingan visual memakai screenshot homepage mobile lama yang tersedia di sesi dan screenshot sesudah refinement untuk homepage, About, spesifikasi, serta admin. Screenshot sesudah tiap halaman ditangkap pada lebar mobile 390 px dan desktop 1366 px dengan tinggi viewport disesuaikan ke tinggi dokumen agar seluruh halaman terlihat. Hasil ditampilkan dalam sesi, bukan disimpan sebagai file proyek. Baseline visual seluruh halaman tidak tersedia.
- Screenshot homepage tambahan mencakup viewport mobile 320 px. Katalog unit juga diperiksa terpisah pada mobile. Screenshot full-height adalah capture viewport yang diperluas, bukan capture full-page native; karena itu perilaku elemen fixed pada capture tinggi tersebut tidak menggantikan pemeriksaan viewport normal.
- Viewport yang diuji untuk homepage, About, spesifikasi, dan admin: 320, 360, 390, 430, 768, 1024, 1366, dan 1440 px pada tinggi 844 px. Pemeriksaan mencakup lebar dokumen, komposisi gambar, responsive grid, serta keberadaan contact bar. Tidak ditemukan horizontal overflow; contact bar mobile tidak menutupi judul unit unggulan pada viewport mobile yang diuji.
- `npm run check`: lulus; memeriksa 19 modul JavaScript, 2 dataset JSON, 11 asset carousel, dan identitas dealer.
- `npm test`: lulus, 6/6 test.
- Tidak ada perubahan pada Pages Functions/D1, skema, autentikasi, API tulis, harga, atau kalkulasi kredit. Pengujian browser terakhir memakai static preview karena `npm run dev` membutuhkan Node.js >=22.12.0 sedangkan runtime yang tersedia adalah Node.js 20.18.0; endpoint Functions tidak tersedia di static preview. Konfigurasi Cloudflare Access/production belum tersedia, sehingga status backend produksi tidak diklaim aktif.
- Tidak ada commit, push GitHub, deployment, atau perubahan DNS.
- 2026-11-20: kedua dataset JSON berhasil diparse.
- 2026-11-20: seluruh 11 path asset carousel dari `site.config.js` ditemukan.
- 2026-11-20: halaman utama, halaman spesifikasi, dan kedua dataset JSON berhasil dilayani oleh local static server dengan HTTP 200.
- 2026-11-20: browser automation memverifikasi tata letak mobile pada 390x844; header CTA tampil sebagai tombol kompak dan CTA kartu menampilkan "Hitung DP & Cicilan" dengan ukuran 282x41px.
- 2026-11-20: browser automation memverifikasi link WhatsApp header umum dan WhatsApp kartu varian; destination menunjuk ke `wa.me/6287817305398` dengan pesan konteks yang sesuai.
- 2026-11-20: browser automation memverifikasi desktop viewport; header CTA, unit primary CTA, floating/mobile bar, footer, dan halaman utama tetap ter-render.

### 13.8 Visual CTA Redesign (Follow-up)

#### Objective
- Make existing contact actions clearly read as primary actions through shape, contrast, scale, icon treatment, spacing, and depth while retaining the site's navy, gold, and Toyota-red identity.
- Improve card price and credit inquiry hierarchy without changing vehicle data, prices, calculations, destinations, or section layout.

#### Before / After Decisions
| Component | Before | After |
|---|---|---|
| Header WhatsApp | Small rectangular dark link; icon and text had little separation; narrow mobile screens reduced it to a tiny icon | Rounded navy gradient action, gold edge/shadow, green icon badge, stronger type; compact mobile version retains a visible WhatsApp label |
| Unit card inquiry | Inline text-like link below prices | Full-width navy gradient action with icon badge, credit eyebrow, arrow badge, rounded corners, and gold depth |
| Card price group | Plain values separated only by rules | Light inset panel, distinct variant labels, and divider to make the price options easier to scan |
| Unit primary action | Flat red rectangle | Rounded red gradient button with an icon disc, clearer size, and gold depth |
| Footer contact | Gold inline text link | Gold filled contact button with icon treatment |
| Fixed mobile bar | Flat red/gold actions on a dark strip | Taller rounded actions with coherent navy/gold system, stronger contrast, and raised shadow |

#### Modified Components and Files
- `index.html`: wrapped the header CTA label for responsive presentation and set an explicit accessible name; link target and navigation structure are unchanged.
- `styles.css`: added scoped styling for header, unit primary, price-card inquiry/prices, footer contact, and fixed mobile actions; no global palette or asset changes.
- `spec.MD`: recorded the visual objectives, changes, and checks.
- `app.js` was not changed in this follow-up. Existing data, credit wording, and link generation remain intact.

#### Validation Results
- `node --experimental-default-type=module --check app.js` and `spec.js` passed; both JSON datasets parsed successfully.
- Browser verification at 390px mobile width confirmed no header overlap, a 43px header CTA, a 73px full-width card CTA, and intact WhatsApp URLs for header, card, unit, and footer actions.
- Browser verification at 1440px confirmed the desktop header/navigation and primary unit CTA render with the new treatments.
- Visual comparison at mobile shows the inquiry CTA now has a distinct filled button surface and price panel, while the old version was an unfilled inline link; the header now uses an icon badge and labeled action, and the fixed bar uses rounded, elevated buttons.
- An earlier 320px check identified the existing carousel-dot strip; full-site follow-up now confirms it stays contained, fixes a separate footer-heading overflow, and passes all eight viewport widths.
- No assets, vehicle records, prices, credit calculations, CTA destinations, or routing were changed.

## 14. Full Showroom Visual Redesign

### Objectives
- Replace the layered/overridden stylesheet and conservative presentation with a coherent responsive showroom using the existing navy, gold, and Toyota-red identity.
- Make featured inventory, OTR choices, customer stories, and dealer contact distinct visual sections without introducing fabricated reviews or promotional claims.
- Preserve existing vehicle images, sales WhatsApp number, Google Maps destination, pricelist values, and credit/business logic.

### Before / After Decisions
| Area | Before | Updated direction |
|---|---|---|
| Page hierarchy | Repeated headings and limited separation between inventory and supporting content | Editorial introduction, featured vehicle, searchable catalog, customer-review workflow, consultation banner, and dealer location/footer |
| Vehicle discovery | Narrow desktop grid and difficult-to-scan OTR choices | Responsive 1/2/3-column cards, visible OTR tiers, model search, and minimum-price budget filters |
| Contact actions | CTA treatments varied by component and viewport | Reused navy/gold/red action hierarchy for header, featured vehicle, unit cards, footer, and fixed mobile bar |
| Mobile layout | Dense sections and overflow-prone elements | Stacked content, mobile model picker, safe-area contact bar, scroll-contained carousel dots, and footer heading scaled to fit |
| Reviews | No real review intake or moderation | Consent-based submissions remain pending until admin approval; no sample reviews or fabricated rating summaries |

### Responsive and Integrity Decisions
- Catalog filtering selects a model that matches the active query/budget; when there are no matches, stale vehicle cards are cleared.
- OTR thresholds use each model's lowest existing `data/pricelist.json` value; no vehicle-body classifications or new prices are invented.
- The only `data/pricelist.json` content correction is dealer identity metadata to match the configured Kiaracondong branch; no price or calculation changed.
- `data/site.config.js` address formatting removes the duplicated `Jalan Jendral Jl.` prefix while retaining the existing Ibrahim Adjie location.
- Removed the renderer's destructive paragraph `innerHTML` assignment that deleted the carousel counter and prevented pricelist initialization.
- Replaced the ineffective `frame-ancestors` meta directive with the corresponding HTTP header already defined in `_headers`.
- SEO metadata is model-specific on spec pages; unavailable specs use `noindex`, structured data contains verified dealer facts only, and no review aggregate schema is fabricated.

### Modified Components and Files
- Public pages/design: `index.html`, `styles.css`, `app.js`, `about.html`, `about.css`, `about.js`, `spec.html`, `spec.css`, `spec.js`.
- Data and discoverability: `data/site.config.js`, `data/pricelist.json` (dealer metadata only), `robots.txt`, `sitemap.xml`, `_headers`.
- Reviews/moderation: `reviews.js`, `admin.html`, `admin.css`, `admin.js`, `functions/`, `migrations/0001_reviews.sql`.
- Local tooling and quality gates: `.gitignore`, `.dev.vars.example`, `package.json`, `package-lock.json`, `wrangler.local.jsonc`, `scripts/check.mjs`, `scripts/dev-local.mjs`, `tests/admin-auth.test.js`, `tests/review-security.test.js`.
- Specification: `spec.MD`.

## 15. Customer Review Workflow and Data Handling
- Public `GET /api/reviews` returns approved records only. New submissions require displayed-name consent, vehicle, 1–5 rating, text, same-origin request, rate-limit allowance, and server-verified Turnstile; accepted submissions are stored with `pending` status.
- The public page shows an explicit empty state until authentic customer reviews are submitted and approved. Form fields do not request phone number or email.
- Admin queue actions include approve, reject, feature/unfeature, photo removal, and deletion. Every moderation action records the authenticated Access email and an audit row.
- D1 tables: `reviews`, `review_photos`, `review_rate_limits`, and `review_audit_log`. Reviews and photos have no automatic retention expiry; deletion is an admin action and remains auditable. Hashed rate-limit rows older than 24 hours are cleaned during later submissions.
- Optional JPEG/PNG/WebP uploads are limited to 5 MB and dimension/pixel constraints. A scoped, expiring, one-use HMAC token binds each upload to its review and photo kind; image metadata is stripped before private R2 storage.
- Pending/rejected images are not public. The public image endpoint requires an approved parent review and a stored photo; admin image access requires Cloudflare Access.
- Rate limit: at most five submissions per hashed client IP per hour. Raw IP is not stored in the review tables.
- Cloudflare Access JWT validation checks RS256 signature/JWKS, issuer, audience, expiry/not-before, and an admin email allowlist. Production must separately apply Access policies to `/admin.html` and `/api/admin/*`.

## 16. Local Development, Deployment Conditions, and Limits
- Local commands: `npm run db:migrate:local`, then `npm run dev`. The dev helper creates a temporary standard Wrangler config and an isolated static-asset staging directory, then removes both on normal exit; it refuses to overwrite a pre-existing root `wrangler.jsonc`.
- `wrangler.local.jsonc` is local-only and contains a zero placeholder D1 ID. It is not a production binding manifest. `.dev.vars.example` deliberately leaves Turnstile keys blank; without required values/bindings the public form is disabled.
- Local test-only Turnstile credentials do not satisfy the production verifier's expected action/hostname checks (Cloudflare's documented dummy Siteverify response uses `example.com` and omits the action). The verifier remains fail-closed; local write/API success needs a suitable configured keypair. Unit tests mock the expected valid verification response.
- Production setup still requires real Cloudflare Pages D1/R2 bindings, schema migration, Turnstile site/secret keys and allowed hostnames, random upload/rate-limit secrets, Cloudflare Access team/audience/admin allowlist, HTTPS, and response headers. None are configured or deployed by this work.
- Wrangler is pinned through the lockfile at `4.165.0`; its declared runtime requirement is Node.js `>=22.12.0`. Validation used Node.js `22.20.0`.
- Asset licensing remains unresolved; confirm permissions before commercial publication.

## 17. Full Redesign Validation Results
- `npm run check`: passed for 15 JavaScript modules, both JSON datasets, 11 carousel assets, and configured dealer identity.
- `npm test`: 6/6 passed (Access JWT, signed upload tokens, image signatures/metadata, Turnstile action/hostname, body limits, and same-origin checks).
- `npm audit` and `npm audit --omit=dev`: 0 vulnerabilities.
- Local D1 migration `0001_reviews.sql`: 9 commands applied successfully. Test review count and rate-limit rows were cleared; no synthetic customer review remains.
- Local Pages Functions server loaded local D1/R2 bindings. Review config correctly returned disabled with no `.dev.vars`; the public list was empty; admin requests fail closed (503 when Access configuration is absent, 401 without a JWT when it is configured).
- A dummy Turnstile submission was rejected because Cloudflare's documented test response lacks the required hostname/action; the rejection was surfaced and did not create a review.
- Browser verified homepage at 320, 360, 390, 430, 768, 1024, 1366, and 1440px with no horizontal overflow; catalog used one, two, then three columns at the expected breakpoints.
- Browser verified carousel counter/navigation, search, price-band filtering, empty-result clearing, matching model cards, mobile picker, WhatsApp destinations, approved-review empty state, About and specification pages at 320/390/768/1440px, and Access denial.
- No production deployment or production activation was attempted.

## 18. Dynamic Cloudflare Full-Stack Architecture

### Architecture Decision
- **Selected architecture:** Cloudflare Pages plus Pages Functions. It preserves the static showroom entry point, existing assets, deployment model, SEO pages, and review/photo APIs while adding D1 and R2 through same-origin routes.
- No frontend framework or full-site rewrite was introduced. Static JSON remains the fallback for catalog and showroom rendering if D1 or `/api/catalog` is unavailable.
- Workers migration was not selected because Pages Functions satisfy the repository's same-origin API needs and Cloudflare Pages is already the intended host.

### Dynamic Data Schema
- `catalog_vehicles`: vehicle/model/unit metadata, source URL, image, ordered hotspot JSON, active state, and timestamps.
- `catalog_pricelists`: model, feature JSON, variant/price JSON, updated date, and active state.
- `catalog_promotions`: title, description, optional image, optional start/end period, active state, order, and timestamps.
- `catalog_settings`: key/value JSON settings such as sales and site metadata, with actor/timestamp auditing.
- Existing `reviews`, `review_photos`, `review_rate_limits`, and `review_audit_log` tables remain the review subsystem.

### Public and Admin APIs
- `GET /api/catalog?resource=all|vehicles|pricelist|promotions|settings`: approved dynamic catalog/settings for public consumers, with caching headers.
- `GET /api/admin/catalog/:resource`: authenticated admin read of a catalog resource.
- `POST /api/admin/catalog/:resource`: authenticated creation of vehicles, pricelist rows, promotions, or settings.
- `PATCH /api/admin/catalog/:resource/:id`: authenticated updates for vehicles, pricelist, and promotions.
- `DELETE /api/admin/catalog/:resource/:id`: authenticated deletion of vehicles, pricelist, or promotions.
- Existing review APIs remain at `/api/reviews`, `/api/reviews/:id/photos/:kind`, `/api/admin/reviews`, and `/api/admin/reviews/:id`.

### Migration and Seed Behavior
- `0002_catalog.sql` creates dynamic catalog tables and indexes.
- `scripts/seed-local.mjs` copies existing repository vehicle, pricelist, sales, and site metadata into local D1. It is for local/preview setup only and must not run against production without explicit review.
- The public app fetches `/api/catalog?resource=all` while preserving `data/pricelist.json` and `data/site.config.js` fallbacks. Dynamic vehicles can replace the local carousel list; no dynamic data is considered loaded until the API returns a non-empty resource.

### Admin Dashboard
- `/admin.html` now shows review totals and D1 catalog/active-promotion counts.
- It includes create forms for vehicles, pricelist models, promotions, and sales/site settings, plus the existing review moderation queue.
- Destructive edit/delete controls for existing catalog rows are not yet exposed in the visual dashboard. Server-side PATCH/DELETE endpoints exist and can be wired into future management UI.
- Cloudflare Access remains mandatory: all `/api/admin/*` operations require a verified Access JWT and allowlisted actor.

### Completed vs Pending
Completed locally:
- Versioned catalog migration and local seed script.
- Public dynamic catalog endpoint.
- Authenticated catalog CRUD API endpoints.
- D1-backed vehicle/pricelist/public fallback integration.
- Expanded admin dashboard and review moderation.
- Existing review upload, Turnstile, moderation, and Access protections.

Pending credentials/production setup:
- Cloudflare account authentication and production Pages project/bindings.
- Production D1 migration and carefully reviewed seed/initial data import.
- R2 bucket binding and media lifecycle policies.
- Production Turnstile site/secret/action/hostname configuration.
- Cloudflare Access team domain, audience, policy, and first-admin allowlist.
- Production settings and DNS cutover.

### Dynamic Full-Stack Validation
- Migrations: `0002_catalog.sql` applied successfully to local D1 with 8 commands.
- Local seed: 11 vehicles and 26 pricelist categories, sales settings, and site metadata seeded from existing repository data.
- No Cloudflare account was authenticated, so no remote resource was created or modified.
- No production deployment or DNS/domain cutover was attempted.

## 19. GUI Recovery and Stabilization

### Baseline Findings
- Rendered homepage used a stronger typography system than the original catalog, but the initial D1-backed catalog selection was alphabetical and could open on All New ALPHARD instead of the featured Zenix.
- The footer rendered a duplicate About/Disclaimer link because `app.js` appended a second link in addition to the existing footer markup.
- The wordmark dealer line duplicated "Tama Tunas Toyota" instead of displaying the Tunas Toyota Kiaracondong branch identity.
- Desktop navigation, hero copy, and catalog controls had readable structure but smaller-than-needed supporting text at larger widths.
- Mobile content required stronger 12–13px body copy, larger card CTAs, and clearer model-picker option sizing.

### Recovery Changes
- Catalog initial selection now matches the featured carousel model (Innova Zenix), with the first category retained as fallback.
- Removed the duplicate footer About/Disclaimer link generated at runtime.
- Corrected the wordmark dealer line to use the configured branch name.
- Increased desktop navigation, hero-description, model-tab, and mobile supporting text sizing.
- Increased mobile card and model-picker controls to improve reachability and readability.
- Retained the existing navy/red/gold/white identity, assets, WA destinations, vehicle data, and credit logic.

### GUI Recovery Validation
- Baseline visual comparison was rendered before and after the recovery changes.
- Desktop recovery screenshot: `gui-recovery-desktop.png` in the session artifact directory.
- Mobile recovery screenshot: `gui-recovery-mobile.png` in the session artifact directory.
- Browser responsive verification passed at 320, 360, 390, 430, 768, 1024, 1366, and 1440px.
- Document width was not greater than viewport width at all eight tested widths.
- At 320–430px, the fixed mobile bar was visible and the catalog remained one-column.
- At 768px and above, the fixed mobile bar was hidden and the Zenix model remained the initial catalog selection.
- The runtime footer now renders two footer links instead of a duplicate About/Disclaimer link.

### Documentation Added
- Added `README.md` with requirements, local development, checks, D1 migration/seed workflow, Cloudflare setup, moderation, and production boundaries.
- Added `.env.example` containing placeholders only.
- Added explicit remote migration and preview deployment scripts; both remain opt-in and do not run automatically.
