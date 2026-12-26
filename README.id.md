<div align="center">

# ETNOS

### Percakapan menjadi pengetahuan

**Perangkat lunak sumber terbuka yang mengubah percakapan sehari-hari di komunitas menjadi pengetahuan bersama yang dimiliki, diperiksa dan diperbaiki oleh komunitas itu sendiri.**

[![Licence AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-blue?style=flat-square)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Svelte 5](https://img.shields.io/badge/Svelte_5-ff3e00?style=flat-square&logo=svelte&logoColor=white)](https://svelte.dev)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-f38020?style=flat-square&logo=cloudflareworkers&logoColor=white)](https://workers.cloudflare.com)
[![Durable Objects (SQLite)](https://img.shields.io/badge/Durable_Objects-SQLite-f38020?style=flat-square&logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/durable-objects/)
[![AT Protocol](https://img.shields.io/badge/AT_Protocol-0085ff?style=flat-square)](https://atproto.com)

[![Foundation checks](https://img.shields.io/github/actions/workflow/status/yohn-maistre/etnos/check.yml?style=flat-square&logo=githubactions&logoColor=white&label=checks)](https://github.com/yohn-maistre/etnos/actions/workflows/check.yml)
[![Deploy ETNOS](https://img.shields.io/github/actions/workflow/status/yohn-maistre/etnos/deploy-etnos.yml?style=flat-square&logo=githubactions&logoColor=white&label=deploy)](https://github.com/yohn-maistre/etnos/actions/workflows/deploy-etnos.yml)
[![Live site etnos.space](https://img.shields.io/badge/live-etnos.space-2da44e?style=flat-square)](https://etnos.space)

[Situs](https://etnos.space) · [Peta Kata](https://etnos.space/peta-kata) · [Dokumentasi](docs/README.md) · [Cara kerjanya](#cara-kerjanya) · [Tur](#tur-singkat) · [Arsitektur](#di-balik-layar) · [Jalankan lokal](#menjalankan-secara-lokal) · [Lisensi](#lisensi-dan-kredit)

[English](README.md) · **Bahasa Indonesia**

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/home-desktop-dark.jpg">
  <img src="docs/assets/readme/home-desktop-light.jpg" alt="Beranda ETNOS di layar desktop dengan data uji. Menu kiri memuat Beranda, Jelajah, Komunitas, bagian Pribadi, serta tautan Pustakawan, Pengaturan dan Tentang etnos. Bagian tengah menampilkan strip langit dan umpan komunitas berimbang bersama Aksara. Bagian kanan menampilkan berita Papua berkelompok dengan label penerbit, daftar komunitas dan tautan Ensiklopedia." width="100%">
</picture>

</div>

> [!NOTE]
> Siapa pun dapat membaca ETNOS secara terbuka di [etnos.space](https://etnos.space). Orang bergabung memakai akun ETNOS di `etnos.space` (dengan kata sandi atau Passkey WebAuthn) atau memakai akun Bluesky yang sudah ada. Layar yang bertanda *(data uji)* di bawah berasal dari uji coba lokal dengan nama rekaan, tidak berasal dari orang sungguhan.

**ETNOS** adalah perangkat lunak komunitas bersumber terbuka, dan [etnos.space](https://etnos.space) adalah penerapan pertamanya untuk Tanah Papua. Di sini orang berbincang, mengirim pesan suara, berdagang lewat Kios, berbagi peluang, serta menyusun kamus dan ensiklopedia yang tetap berada di tangan komunitas.

## Mengapa ETNOS ada

Orang di seluruh Tanah Papua sudah menulis dan merekam pengetahuan setiap hari, tetapi wadah yang ada memisahkannya dan membuatnya cepat hilang.

- Tulisan sehari-hari tersebar di situs berita kecil, grup Facebook kota, keterangan foto Instagram dan grup WhatsApp yang tidak saling terhubung lalu tenggelam dalam beberapa hari.
- Sebagian besar catatan terbitan tentang Papua ditulis oleh orang luar dan tersimpan di jurnal, buku mahal serta museum di luar negeri. Survei sumber proyek ini pada tiga wilayah adat mencatat **105 sumber** yang tersebar di tempat seperti Leiden, Canberra dan Jayapura.
- Badan Bahasa mencatat sekitar **428 bahasa daerah** di Tanah Papua, jumlah terbanyak di Indonesia menurut [Antara Papua](https://papua.antaranews.com/berita/730961/balai-bahasa-papua-dan-pemkab-jayapura-tingkatkan-bahasa-sentani).
- Basis data daftar kata terbuka terbesar untuk Nugini, TransNewGuinea.org, hanya memuat **41 kata Ekari** dari satu sumber tahun 1975, sedangkan kamus Ekari terbitan terbesar masih berasal dari Steltenpool tahun 1969.

<details>
<summary><b>Hukum dan kebijakan Indonesia sudah meminta apa yang dibangun ETNOS</b></summary>

<br>

| Aturan | Isinya |
| --- | --- |
| Kongres Kebudayaan Indonesia 2023 | Observatorium kebudayaan (gagasan 10), kedaulatan masyarakat adat atas sumber pengetahuan budayanya (gagasan 9), serta perangkat digital yang mengelola data budaya dan membantu mewariskan pengetahuan (gagasan 8). |
| [UU 5/2017](https://pasal.id/peraturan/uu/uu-no-5-tahun-2017) tentang Pemajuan Kebudayaan | Rencana kebudayaan daerah yang disusun mulai dari kabupaten ke atas, dilengkapi PP 87/2021 untuk sistem data kebudayaan terpadu. |
| UU 2/2021 tentang Otonomi Khusus Papua (Otsus), [teks lengkap](https://peraturan.bpk.go.id/Download/165578/UU%20Nomor%202%20Tahun%202021.pdf) | Kewajiban provinsi untuk melindungi budaya Papua (Pasal 57), memelihara bahasa daerah (Pasal 58) dan melindungi kekayaan intelektual Orang Asli Papua (Pasal 44). |
| [PP 56/2022](https://peraturan.bpk.go.id/Details/233504/pp-no-56-tahun-2022) | Inventarisasi nasional kekayaan intelektual komunal yang mencakup ekspresi budaya tradisional dan pengetahuan tradisional. |

</details>

Rincian latar belakang dan daftar sumbernya tersimpan dalam catatan pribadi para pengelola.

## Cara kerjanya

Anggota menulis, merekam pesan suara dan membagikan foto di komunitasnya seperti biasa. ETNOS mengubah apa yang dibagikan menjadi pertanyaan kecil, misalnya *apakah kata ini berarti "lidah"?* atau *apakah posting ini tentang Danau Tigi?* Anggota saling memeriksa di Periksa, sehingga hanya hasil yang disepakati komunitas yang masuk ke Kamus atau Ensiklopedia. Sisanya tetap tersimpan sebagai percakapan di halaman tempat atau topik yang sesuai.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/diagram-loop-id-dark.svg">
    <img src="docs/assets/diagram-loop-id-light.svg" alt="Yang sudah dibagikan orang (posting, foto tumbuhan atau burung, pesan suara, hasil pindai 3D) menjadi pertanyaan kembali kepada mereka. Anggota memeriksanya di Periksa, lalu hasilnya masuk ke Kamus komunitas, menjadi entri baru di Ensiklopedia, atau menjadi Percakapan pada entri yang sudah ada. Entri dipakai oleh Situs dan peta pengetahuan." width="100%">
  </picture>
</p>

Di balik layar hanya ada empat jenis catatan utama. Sebuah **Akun** menulis **Jejak** (posting, foto, suara, pindai 3D) di dalam sebuah **Ruang** (komunitas). Keduanya dapat ditandai *tentang* sebuah **Entri**, yaitu tempat, bahasa, suku, spesies, lembaga atau kata yang masing-masing punya satu halaman di `/wiki/<slug>`.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/diagram-kinds-id-dark.svg">
    <img src="docs/assets/diagram-kinds-id-light.svg" alt="Empat jenis hal. Sebuah Akun (orang atau Aksara) memposting di sebuah Ruang dan menulis Jejak. Jejak dan Ruang bisa tentang sebuah Entri, sebuah Akun bisa mengelola sebuah Entri, dan sebuah Entri bisa menjadi bagian dari Entri lain." width="100%">
  </picture>
</p>

## Tur singkat

Halaman **Ensiklopedia** memberi setiap tempat, bahasa, suku, spesies, bentang alam, benda dan lembaga di Tanah Papua satu alamat tetap yang memuat sumber, riwayat tinjauan dan percakapan publiknya. Tujuh lensa pengetahuan kini berbagi satu bilah navigasi (`Ensiklopedia`, `Bahasa`, `Peta Kata`, `Silsilah`, `Penampil`, `Lini masa` dan `Katalog data`). **Penampil** layar penuh membuka foto spesimen, suara dan model 3D (`.glb`, `.spz`, `.rad`, `.ply`) dengan streaming HTTP Range, cadangan WebGL1 dan pin spasial 3D yang dapat diklik, sementara peta pengetahuan menata seluruh entri menurut ukuran dan rentang waktunya.

<p align="center"><img src="docs/assets/readme/strip-ensiklopedia.jpg" alt="Empat layar ponsel. Halaman Ensiklopedia dengan bilah lensa dan korsel spesimen 3D. Peta titik Bahasa untuk 256 bahasa di Tanah Papua. Daftar isi Penampil berisi spesimen 3D dan spesies. Katalog data yang memuat dataset publik beserta lisensinya." width="100%"></p>

Fitur **Kamus dalam posting** menggarisbawahi kata bahasa daerah di komunitas bahasa sehingga anggota cukup mengetuk kata itu untuk menjawab satu pertanyaan (*Artinya lidah?*). Anggota dapat menambahkan rekaman suara pelafalan, berlatih lewat Mode belajar, mencetak **Lembar Ajar** ber-QR untuk sekolah, dan mendengar padanan kata di 256 bahasa Papua lewat [Peta Kata](https://etnos.space/peta-kata).

<p align="center"><img src="docs/assets/readme/strip-kamus.jpg" alt="Empat layar ponsel komunitas bahasa Mee dengan data uji. Posting dengan kata Ekari bergaris bawah. Kartu kata yang bertanya apakah duwaa berarti kebun. Mode belajar dengan jenis kata berwarna dan kartu Kata hari ini. Tumpukan Periksa untuk kata duwaa." width="100%"></p>

Fitur **Silsilah dan Cetak** mencatat silsilah marga, leluhur, kelompok dan tempat dari berbagai sumber secara berdampingan, disertai catatan jelas bahwa ETNOS tidak menentukan status maupun keabsahan marga. Anggota dapat menelusuri hubungan tercatat antar marga atau tempat, mengunduh berkas JSON atau CSV, serta mencetak buku A4 atau A5 lewat **Cetak**, *Lembar Ajar* ber-QR dan *Kartu Asal* ber-QR empat per halaman.

<p align="center"><img src="docs/assets/readme/strip-silsilah-cetak.jpg" alt="Empat layar ponsel. Beranda Silsilah dengan catatan netralitas dan kartu suku Mee. Halaman Marga Nawipa dengan kelompok menurut sumber dan arti nama. Penelusur hubungan antarmarga dengan filter dasar. Pratinjau cetak buku A4/A5 Marga Nawipa dengan kode QR." width="100%"></p>

Tab **Percakapan** menautkan posting publik ke paling banyak lima entri, menyarankan nama yang muncul di dalam teks, dan menanyakan pilihan saat satu nama punya dua arti (misalnya Kabupaten Puncak Jaya dan Gunung Puncak Jaya). Posting publik lalu tampil di setiap halaman entri terkait, dan halaman wilayah adat menghimpun percakapan dari tempat-tempat di dalamnya.

<p align="center"><img src="docs/assets/readme/strip-percakapan.jpg" alt="Empat layar ponsel dengan data uji. Posting yang bertanya apakah Puncak Jaya berarti kabupaten atau gunung. Penulis posting yang menyarankan entri dari nama di dalam teks. Tab Percakapan Mee Pago yang memuat posting dari tempat di dalamnya. Tab Percakapan kosong yang mengajak orang menulis posting pertama tentang Danau Tigi." width="100%"></p>

**Jajak pendapat, Periksa, dan meja kerja Aksara** mengubah pembacaan harian menjadi sumbangan singkat yang sukarela. Komunitas dapat membuka pertanyaan `Pilih satu` dan `Tebak dulu` yang jumlah gabungannya tampil pada tab *Riset dan data* di halaman entri tanpa menampilkan nama pemilih. Kartu *Periksa* di umpan beranda membatasi jumlah tampilan per sesi, halaman tempat mengumpulkan jadwal acara dan daftar Kios setempat, dan `/aksara` menampilkan catatan kerja mingguan Aksara secara terbuka.

<p align="center"><img src="docs/assets/readme/strip-polls-aksara.jpg" alt="Empat layar ponsel dengan data uji. Umpan mode gelap berisi ringkasan jajak pendapat dan kartu Periksa tentang Danau Tigi. Tab Riset dan data pada entri Nabire dengan jajak pendapat Tebak dulu dan angka rujukan. Ringkasan tempat Nabire berisi Kios dan acara mendatang. Halaman /aksara yang memuat jumlah kerja mingguan." width="100%"></p>

Profil **Lembaga dan Kios** memberi dewan adat, sanggar, sekolah dan kantor distrik ruang resmi dengan suara mereka sendiri di samping halaman Ensiklopedianya. Anggota dapat membuka Kios dengan cetakan **Kartu Asal** ber-QR untuk menautkan hasil kerajinan atau pangan ke pembuatnya, serta membuat kartu **Peluang** (beasiswa, hibah, lowongan kerja) dan **Titip bagasi** antar kota.

<p align="center"><img src="docs/assets/readme/strip-lembaga.jpg" alt="Empat layar ponsel dengan data uji. Profil lembaga sebuah Dewan Adat dengan teksnya sendiri dan alamat kantor. Profil anggota dengan Kios yang menawarkan pinang, sayur gedi dan noken. Pengaturan komunitas dengan label tempat, topik dan bahasa. Entri Ensiklopedia yang dikelola lembaga." width="100%"></p>

Layanan **Situs** memungkinkan lembaga menerbitkan situs web ringan tanpa JavaScript dari data publik yang sudah tersimpan di ETNOS. Kini tersedia tujuh templat (`sampul`, `poster`, `tanah`, `pesisir`, `kampus`, `gereja` dan `bahasa`) dengan enam huruf terbuka yang diperkecil ukurannya, peta wilayah acuan SVG, alamat `nama.etnos.space` yang menyatu dengan nama akun, domain sendiri, riwayat versi dan penyaring lisensi untuk menjaga data nonkomersial tetap di luar keluaran berbayar.

<p align="center"><img src="docs/assets/readme/strip-situs.jpg" alt="Empat layar ponsel dengan data uji. Situs editorial untuk sebuah sanggar dengan foto ukiran besar. Situs bergaya kantor untuk kantor distrik dengan tombol WhatsApp dan telepon. Penyunting Situs yang menampilkan pratinjau serta pilihan templat dan warna." width="100%"></p>

## Fitur

Tabel berikut mencatat fitur utama ETNOS beserta statusnya di [etnos.space](https://etnos.space).

| Fitur | Fungsinya | Status |
| --- | --- | --- |
| Ensiklopedia, Lensa, Jejak Hari & Penampil | Satu halaman per entri dengan sumber, bilah tinjauan wiki langsung, riwayat, Percakapan, 7 lensa pengetahuan, kronik malam Jejak Hari (`/hari/:day`), peta pengetahuan, katalog data dan Penampil spesimen/3D layar penuh. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Kamus & Peta Kata | Kata bergaris bawah dalam posting, kartu kata, terjemahan Artinya, Mode belajar, Kata hari ini, ekspor CSV/CLDF, cetakan Lembar Ajar ber-QR dan atlas suara `/peta-kata` di 256 bahasa. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Silsilah & Cetak | Silsilah marga, leluhur dan tempat dari banyak sumber disertai catatan netralitas, penelusur hubungan, ekspor JSON/CSV, serta cetakan buku A4/A5, Lembar Ajar ber-QR dan Kartu Asal ber-QR empat per halaman. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Jajak pendapat, Periksa & ringkasan tempat | Pertanyaan `Pilih satu` dan `Tebak dulu` yang dirangkum di tab *Riset dan data*, kartu *Periksa* di umpan beranda, daftar acara dan Kios di halaman tempat, serta endpoint `/v1/wiki/growing`, `/v1/wiki/gaps` dan `/v1/kios/rules`. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Pesan suara & Bantu tulis | Perekam suara di peramban, pemutar kecepatan 0,75x untuk belajar, kontrol protokol budaya, Bantu tulis transkrip komunitas, transkrip awan opsional khusus klip publik, pelafalan Kamus dan penerimaan audio WhatsApp lewat PWA. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Pindai 3D Gaussian Splat & pin spasial | Modul `Spark 2.x` yang dimuat sesuai kebutuhan beserta cadangan WebGL1 untuk berkas `.glb`, `.spz`, `.rad` (dengan streaming HTTP Range) dan `.ply`, pin spasial 3D yang dapat diklik serta pekerja GPU Modal opsional (`packages/splat-worker`). | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Periksa & Saluran | Kartu geser pemeriksaan klaim, saluran opt-in Pl@ntNet untuk foto tumbuhan publik, dan Kurasi Balik catatan komunitas pada koleksi museum IIIF dengan ekspor W3C JSON-LD. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Aksara terjadwal | Pustakawan AI publik dengan meja kerja mingguan `/aksara`, konsolidasi malam yang mempertahankan sumber berbeda berdampingan, balasan streaming SSE, paket uji 40 kasus `evals/` dan batas biaya harian yang diatur pengurus. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Komunitas, Lembaga, Pustaka, Kios & Peluang | Ruang publik dan privat, ruang kerja terpisah lembaga, Pustaka terlingkup dengan gerbang terbit turunan berizin manusia, Kios ber-QR Kartu Asal, serta kartu Peluang dan Titip bagasi. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Kabar majemuk menurut tempat | Berita dari berbagai penerbit Papua yang dikelompokkan menurut wilayah dengan prioritas media utama Tanah Papua, pengaturan sumber langsung, dan usulan media oleh anggota, dengan sumber aslinya dicantumkan. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Studio Situs v2 & CLI `etnos` | Tujuh templat situs web tanpa JavaScript dengan banyak halaman (`/`, `/karya`, `/pustaka`, `/kontak`), dwibahasa (`?lang=en`), blok `Kartu tautan & aksi`, domain sendiri, `ETNOS_MODE=home|node`, perpindahan Server & Data bertanda tangan, dan CLI `etnos`. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Alur sambutan & pembuatan ruang | Layar sambutan terbelah dan kartu undangan `/antrean/<token>`, langkah `/mulai` 3 tahap dengan 16 ruang minat hari pertama serta contoh lembaga (`Abstraksi`, `Alumni AS`), dan formulir cepat `/komunitas/baru` serta `/lembaga/baru` dengan pratinjau langsung. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| PWA luring & tampilan Grafit | Tembolok IndexedDB khusus data publik anonim dan service worker (`etnos-paket-v2`), antrean suara/simpan luring per akun, aksi optimis 0 ms dengan pembatalan otomatis bila gagal, tema dasar Grafit dengan peralihan senja/fajar dan bunyi notifikasi opsional. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Undangan, moderasi & telemetri | Tautan antrean undangan privat `/antrean/<token>`, undangan anggota dan pengurus, fitur blokir/bisukan/karantina pengurus, log perubahan `domain_events`, batas biaya model harian, pelacakan `x-etnos-trace` dan sampel RUM. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Host identitas ETNOS & Passkey | PDS AT Protocol multi-akun (`akun.etnos.space`) dengan Passkey WebAuthn, batas pendaftaran ramah Wi-Fi bersama, cadangan CAR di R2 dan sinkronisasi izin AT Protocol Spaces alfa untuk komunitas privat. | ![Berjalan](https://img.shields.io/badge/Berjalan-2da44e?style=flat-square) |
| Pesan langsung terenkripsi | Pesan langsung terenkripsi ujung ke ujung antar perangkat. | ![Sedang diuji](https://img.shields.io/badge/Sedang_diuji-d29922?style=flat-square) |

## Di balik layar

Seluruh mesin inti dan aplikasi web ditulis dengan TypeScript. Mesin yang sama berjalan di Cloudflare Workers (di dalam Durable Object SQLite dengan cache tepi khusus pembaca anonim untuk halaman publik) serta berjalan secara lokal di Node 24 dengan SQLite.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/diagram-architecture-id-dark.svg">
    <img src="docs/assets/diagram-architecture-id-light.svg" alt="Arsitektur. Aplikasi web Svelte 5 dan alamat Situs di nama.etnos.space memanggil API Worker di Cloudflare Workers. Worker memakai node ETNOS di Durable Object SQLite dan runtime Aksara dengan gerbang modelnya. Worker memasukkan orang lewat OAuth ke host identitas, yaitu PDS yang memakai AT Protocol dan menyimpan satu Durable Object per akun serta blob R2." width="100%">
  </picture>
</p>

Akun pengguna disimpan di host identitas AT Protocol, yaitu protokol terbuka yang juga dipakai Bluesky. Pemilik akun sudah dapat mengunduh repositorinya, pengelola dapat mencadangkan arsip CAR ke R2, dan data komunitas privat tidak pernah masuk ke catatan AT publik, cache publik, hasil pencarian, atau layanan pihak luar.

ETNOS dirancang untuk dijalankan sebagai banyak rumah mandiri di berbagai wilayah. Setiap wilayah menjalankan penerapannya dengan tata kelolanya sendiri dan hanya membagikan data publik yang dipilih lewat pengenal terbuka (Glottolog, Concepticon, GBIF, Wikidata, W3C Web Annotations). Panduan pemindahan ke akun Cloudflare Free terpisah tersedia di [docs/ops/fresh-cloudflare-migration.md](docs/ops/fresh-cloudflare-migration.md).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/diagram-homes-id-dark.svg">
    <img src="docs/assets/diagram-homes-id-light.svg" alt="Dua rumah ETNOS, satu untuk Tanah Papua dan satu untuk wilayah lain, masing-masing dengan komunitas, Kamus dan entrinya. Keduanya hanya mengirim catatan publik ke indeks bersama dengan kunci GBIF, Glottolog, Concepticon dan Wikidata, yang menjadi atlas kata yang diperiksa penutur." width="100%">
  </picture>
</p>

## Prinsip

Enam aturan dasar berikut berlaku untuk setiap fitur di dalam kode ETNOS.

1. Manusia memegang keputusan akhir, karena pengurus dan anggota dapat memeriksa, memperbaiki atau mengembalikan setiap draf yang ditulis Aksara.
2. Setiap tindakan AI membawa label AI yang jelas, berjalan dalam batas harian yang diatur pengurus, dan tercatat di log kerja publik.
3. Sumber selalu mendapat kredit, dan sumber yang dibagikan sebatas judul tetap ditampilkan sebatas judul.
4. Data privat tetap privat pada hitungan, pencarian, cache publik, saluran luar dan saran AI.
5. Istilah lokal dan nama akun dipertahankan apa adanya, dan perbedaan pendapat di komunitas tetap ditampilkan tanpa dipaksa seragam.
6. Seluruh fungsi inti komunitas tetap berjalan saat AI dimatikan.

## Menjalankan secara lokal

Pasang Node 24.19 atau yang lebih baru, lalu jalankan pemeriksaan tipe dan uji otomatis.

```bash
npm ci --ignore-scripts
npm run check
npm test
npm run eval:aksara
```

Jalankan simpul lokal dengan data contoh sintetis.

```bash
npm run demo      # membuat data contoh di basis data kosong
npm start         # melayani http://127.0.0.1:7342
```

Bangun aplikasi web Svelte 5 dan uji bundel Cloudflare Worker.

```bash
npm ci --prefix apps/web --ignore-scripts
npm run build:ui
npm run build:worker
```

Pengaturan memakai awalan `ETNOS_*`, sementara nama lama `STRATA_*` tetap berfungsi ([nama pengaturan](docs/accounts-and-hosting/engineering.md#cloudflare-development)). Bacalah [AGENTS.md](AGENTS.md) sebelum berkontribusi karena berkas itu memuat aturan wajib untuk isolasi akses, penarikan data dan uji. Penamaan antarmuka mengikuti [docs/naming.md](docs/naming.md), gaya tulisan publik mengikuti [docs/voice.md](docs/voice.md), laporan keamanan melalui [SECURITY.md](SECURITY.md), dan rincian masuk akun ada di [AUTH.md](AUTH.md).

## Susunan repositori

```text
src/                   Simpul ETNOS: komunitas, posting, suara, pindai 3D, Saluran, Silsilah, Situs, Peta Kata, wiki, cache tepi, Worker
apps/web/              Aplikasi web PWA Svelte 5 berbahasa Indonesia, tembolok luring, Spark 2.x dan penampil 3D WebGL1
packages/pds/          Host identitas AT Protocol multi-akun (Passkey, Spaces alfa, cadangan CAR R2)
packages/resident-pi/  Worker runtime residen opsional untuk jadwal tugas Aksara
packages/splat-worker/ Pekerja GPU Modal opsional untuk mengubah video menjadi 3DGS (.spz)
evals/                 Paket uji emas 40 kasus untuk suara, penjaga dan sumber Aksara
docs/                  Rencana, keputusan, riset, panduan operasi dan catatan rilis
scripts/               Skrip pemasangan, migrasi dan utilitas
deploy/                Penanda rilis untuk pemicu deploy GitHub Actions
test/                  Uji unit, batas akses dan integrasi workerd
```

## Dokumentasi

Dokumen teknis berikut berbahasa Inggris.

| Dokumen | Isinya |
| --- | --- |
| [docs/ops/operator-guide.md](docs/ops/operator-guide.md) | Panduan operasi harian: Dasbor, undangan, Situs, kunci layanan, cadangan dan deploy |
| [docs/ops/situs-subdomains.md](docs/ops/situs-subdomains.md) | Panduan subdomain wildcard `*.etnos.space` dan domain sendiri |
| [docs/ops/fresh-cloudflare-migration.md](docs/ops/fresh-cloudflare-migration.md) | Panduan migrasi ke akun Cloudflare Free terpisah |
| [docs/performance.md](docs/performance.md) | Batas ukuran skrip dan gaya muatan awal yang diperiksa saat build |
| [docs/architecture/post-visibility.md](docs/architecture/post-visibility.md) | Satu aturan visibilitas dan daftar seluruh pembacaan posting |
| [docs/accounts-and-hosting/engineering.md](docs/accounts-and-hosting/engineering.md) | Panduan pengembang dan operator |

Semua dokumen terindeks di [docs/README.md](docs/README.md). Diagram di README ini dibuat dengan [pele](https://pele.run) lewat [docs/assets/build-diagrams.mjs](docs/assets/build-diagrams.mjs).

## Latar belakang

<details>
<summary><b>ETNOS tumbuh beberapa tahun sebelum repositori ini</b></summary>

<br>

- Pada **2023**, gagasan dan nama ETNOS mulai disusun.
- Pada **Maret 2025**, [Saireri ETNOS](https://github.com/yohn-maistre/saireri-etnos) hadir sebagai klien web awal untuk forum komunitas terfederasi berbasis [Photon](https://github.com/Xyphyn/photon).
- Pada **Maret 2026**, [Honai Metro](https://github.com/yohn-maistre/honai-metro) bercabang dari Photon sebagai klien fediverse bertema Papua dengan antarmuka bahasa Indonesia, wiki Papua dan dasbor provinsi.
- Pada **31 Oktober 2026**, repositori ini dimulai di atas AT Protocol agar setiap orang memiliki akunnya sendiri sementara mesinnya dibangun di sekitar pengetahuan komunitas dan pengelola yang transparan.

</details>

## Lisensi dan kredit

ETNOS berlisensi [AGPL-3.0-only](LICENSE), sehingga siapa pun yang menjalankan versi ubahan untuk orang lain wajib membagikan perubahan kodenya.

- Host identitas di `packages/pds` adalah cabang dari [Cirrus](https://github.com/ascorbic/cirrus) karya Matt Kane dan para kontributor dengan lisensi MIT di [`packages/pds/LICENSE.cirrus`](packages/pds/LICENSE.cirrus).
- Klien web ETNOS sebelumnya bertumpu pada [Photon](https://github.com/Xyphyn/photon) (AGPL-3.0-only; lihat [`apps/web/licenses/photon-AGPL.txt`](apps/web/licenses/photon-AGPL.txt)) dan terinspirasi dari perilaku forum PieFed.
- Pemberitahuan lisensi pihak ketiga untuk aplikasi web tersedia di [`apps/web/licenses`](apps/web/licenses) dan [`apps/web/public/third-party-notices.txt`](apps/web/public/third-party-notices.txt).
