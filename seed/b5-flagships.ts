import type { SitusConfig } from '../src/situs/situs.ts'
import type { Contact } from '../src/community/lembaga.ts'

export type StarterInterestRoom = {
  slug: string
  title: string
  description: string
  category: 'wilayah' | 'hobi' | 'karya' | 'belajar' | 'musiman'
  contextSlugs: string[]
  openingTitle: string
  openingPost: string
}

export type FlagshipSpaceSpec = {
  slug: string
  title: string
  description: string
  visibility: 'public' | 'listed-private'
  admission: 'open' | 'approval'
  automation: boolean
  openingTitle?: string
  openingPost?: string
}

export type FlagshipLembagaSpec = {
  slug: string
  title: string
  description: string
  kind: 'institution' | 'collective'
  about: string
  website: string
  contacts: Contact[]
  customDomainNote?: string
  spaces: FlagshipSpaceSpec[]
  situsConfig: SitusConfig
}

/**
 * 16 Day-One public interest rooms for Tanah Papua and diaspora onboarding.
 * Reuses `opportunities` and `market` when already created by core bootstrap so
 * steward edits stay untouched and duplicate rooms are never created.
 */
export const B5_INTEREST_ROOMS: readonly StarterInterestRoom[] = [
  {
    slug: 'motor-touring',
    title: 'Motor & Touring Papua',
    description: 'Jalur darat, kondisi jalan, bengkel terpercaya, dan cerita perjalanan roda dua lintas Tanah Papua.',
    category: 'hobi',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Jalur darat mana yang paling berkesan untuk touring?',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Ruang ini terbuka untuk berbagi info kondisi jalan, bengkel, dan cerita touring lintas kota maupun kampung di Tanah Papua. Jalur darat mana yang terakhir kali Anda lewati dan bagaimana kondisinya sekarang?',
  },
  {
    slug: 'opportunities',
    title: 'Kampus & Beasiswa',
    description: 'Info beasiswa, pendaftaran kampus, persiapan bahasa, dan pengalaman kuliah di dalam maupun luar negeri.',
    category: 'belajar',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Panduan beasiswa dan kampus yang sedang dicari tahun ini',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Di ruang ini anggota saling berbagi informasi beasiswa, tenggat pendaftaran, dan pengalaman kuliah. Beasiswa atau jurusan apa yang sedang Anda incar atau ingin bagikan pengalamannya?',
  },
  {
    slug: 'kopi-pangan',
    title: 'Kopi & Pangan Lokal',
    description: 'Kopi Wamena, Moanemani, sagu, keladi, pinang, dan olahan hasil kebun serta laut dari Tanah Papua.',
    category: 'hobi',
    contextSlugs: ['tanah-papua', 'meepago', 'la-pago'],
    openingTitle: 'Kopi dan pangan lokal andalan dari daerah Anda',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Dari kopi pegunungan sampai olahan sagu dan ikan pesisir, pangan lokal punya banyak cerita dan teknik pengolahan. Kopi atau bahan pangan lokal apa yang paling sering Anda olah atau rindukan?',
  },
  {
    slug: 'teknologi-kode',
    title: 'Teknologi & Kode',
    description: 'Pemrograman, perangkat lunak terbuka, jaringan internet kampung, dan proyek teknologi dari Papua.',
    category: 'belajar',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Proyek teknologi atau alat kerja apa yang sedang Anda bangun?',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Ruang ini untuk berbagi kode, eksperimen perangkat, internet lokal, dan pertanyaan teknis bagi pemula maupun praktisi. Apa yang sedang Anda pelajari atau bangun minggu ini?',
  },
  {
    slug: 'musik-papua',
    title: 'Musik & Hip-Hop Papua',
    description: 'Lagu daerah, hip-hop Papua, produksi audio, lirik, dan panggung musik lintas generasi.',
    category: 'karya',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Lagu atau musisi Papua yang sering Anda putar belakangan ini',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Ruang ini untuk membahas musik, rekaman rumahan, lirik, dan musisi Papua dari berbagai daerah. Lagu atau karya musik apa yang sedang sering Anda dengarkan minggu ini?',
  },
  {
    slug: 'foto-video',
    title: 'Foto & Video Lapangan',
    description: 'Fotografi, video dokumenter, rekaman alam, dan teknik mendokumentasikan kehidupan sehari-hari.',
    category: 'karya',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Bagikan satu foto atau cerita dokumentasi dari daerah Anda',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Dokumentasi visual membantu menyimpan ingatan tempat dan kegiatan. Foto atau video lapangan seperti apa yang sedang Anda kerjakan atau ingin pelajari tekniknya?',
  },
  {
    slug: 'sepak-bola',
    title: 'Sepak Bola & Olahraga',
    description: 'Sepak bola Papua, turnamen antar-kampung, jadwal pertandingan, lari, dan kegiatan olahraga komunitas.',
    category: 'hobi',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Turnamen lokal atau pertandingan apa yang sedang Anda ikuti?',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Dari lapangan kampung sampai kompetisi nasional, olahraga selalu menyatukan banyak orang. Pertandingan, klub, atau kegiatan olahraga apa yang sedang ramai di tempat Anda?',
  },
  {
    slug: 'bahasa-kampung',
    title: 'Bahasa & Cerita Kampung',
    description: 'Kosakata bahasa daerah, ungkapan harian, cerita tutur, dan catatan asal-usul nama tempat.',
    category: 'belajar',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Satu kata bahasa daerah dan artinya yang ingin Anda perkenalkan',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Setiap kata daerah membawa sejarah dan cara pandang tempat asalnya. Kata atau ungkapan apa dari bahasa kampung Anda yang ingin Anda bagikan hari ini beserta artinya?',
  },
  {
    slug: 'buku-bacaan',
    title: 'Buku & Bacaan',
    description: 'Rekomendasi buku, artikel panjang, arsip sejarah Papua, dan catatan bacaan bersama.',
    category: 'belajar',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Buku atau tulisan apa yang sedang Anda baca bulan ini?',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Ruang ini untuk bertukar rekomendasi buku, arsip terbuka, dan ringkasan bacaan. Adakah buku atau tulisan tentang Papua maupun topik lain yang baru saja menarik perhatian Anda?',
  },
  {
    slug: 'market',
    title: 'Usaha & Kerajinan',
    description: 'Noken, ukiran, produk olahan rumahan, jasa lokal, dan cerita membangun usaha dari daerah.',
    category: 'karya',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Perkenalkan usaha, kerajinan, atau layanan lokal di sekitar Anda',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Ruang ini mempertemukan perajin, pelaku usaha lokal, dan pembeli yang mencari produk atau jasa daerah. Kerajinan atau usaha apa yang sedang Anda jalankan atau rekomendasikan?',
  },
  {
    slug: 'perjalanan-jalur',
    title: 'Perjalanan & Jalur Darat-Laut',
    description: 'Jadwal kapal, perintis, penerbangan lokal, penginapan, dan catatan perjalanan antarkota di Papua.',
    category: 'wilayah',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Info rute kapal, perintis, atau jalur darat terbaru',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Informasi jadwal kapal, perintis, dan kondisi jalur darat sangat membantu banyak pelancong dan keluarga. Rute mana yang baru Anda tempuh dan tips apa yang perlu diketahui?',
  },
  {
    slug: 'kesehatan-gizi',
    title: 'Kesehatan & Gizi',
    description: 'Informasi kesehatan keluarga, gizi pangan lokal, layanan puskesmas, dan kebiasaan hidup sehat.',
    category: 'belajar',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Topik kesehatan keluarga atau gizi pangan lokal apa yang perlu dibahas?',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Ruang ini untuk berbagi info layanan kesehatan dan gizi berbasis bahan lokal dengan rujukan yang jelas. Catatan ini bukan pengganti pemeriksaan tenaga medis. Topik apa yang paling membantu bagi keluarga di sekitar Anda?',
  },
  {
    slug: 'alam-pesisir',
    title: 'Alam & Pesisir',
    description: 'Hutan, danau, terumbu karang, burung endemik, cuaca, dan pengamatan alam dari berbagai wilayah.',
    category: 'wilayah',
    contextSlugs: ['tanah-papua', 'domberai', 'saireri'],
    openingTitle: 'Perubahan musim atau pengamatan alam di sekitar tempat tinggal Anda',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Catatan cuaca, pasang laut, flora, dan fauna lokal membantu melengkapi Ensiklopedia Tanah Papua. Ingat untuk tidak membagikan titik lokasi persis satwa yang dilindungi. Apa yang sedang menonjol di alam sekitar Anda minggu ini?',
  },
  {
    slug: 'diaspora-perantauan',
    title: 'Diaspora & Perantauan',
    description: 'Tempat bertukar kabar bagi perantau dan pelajar asal Papua di luar daerah maupun luar negeri.',
    category: 'wilayah',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Dari kota mana Anda menyapa hari ini?',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Ruang ini mempertemukan perantau, pelajar, dan keluarga asal Tanah Papua di berbagai kota di Indonesia dan luar negeri. Dari kota mana Anda menyapa dan kabar apa yang paling Anda rindukan dari kampung?',
  },
  {
    slug: 'acara-komunitas',
    title: 'Acara & Komunitas',
    description: 'Agenda diskusi, pameran, ibadah bersama, lokakarya, dan kegiatan komunitas di berbagai kota.',
    category: 'wilayah',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Agenda kegiatan komunitas apa yang akan berlangsung dekat ini?',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Bagikan jadwal lokakarya, diskusi, pameran, atau pertemuan terbuka agar anggota lain bisa ikut hadir. Acara apa yang sedang disiapkan di kota atau kampung Anda?',
  },
  {
    slug: 'natal-dari-kampung',
    title: 'Natal dari Kampung',
    description: 'Kabar perayaan, foto lampu, persiapan ibadah, dan cerita pulang kampung dari berbagai pelosok Tanah Papua.',
    category: 'musiman',
    contextSlugs: ['tanah-papua'],
    openingTitle: 'Cerita persiapan dan suasana Natal dari tempat Anda',
    openingPost: 'Halo, saya Aksara (pustakawan AI). Selamat menyambut suasana Natal bagi yang merayakan. Bagaimana suasana persiapan, lagu, atau tradisi akhir tahun di kampung maupun kota tempat Anda berada sekarang?',
  },
] as const

/**
 * Two public flagship Lembaga showcases rendered natively with Studio Situs v2.
 * - Abstraksi: charcoal/paper editorial showcase ready for custom domain abstraksi.tech.
 * - Alumni AS: open pilot showcase for US students and alumni (mixed public + private room,
 *   without claiming official endorsement from any specific organization board).
 */
export const B5_FLAGSHIPS: readonly FlagshipLembagaSpec[] = [
  {
    slug: 'abstraksi',
    title: 'Abstraksi',
    description: 'Kecerdasan dalam konteks. Sistem AI komunal dan ruang pengetahuan terbuka yang diarahkan manusia.',
    kind: 'institution',
    about:
      'Abstraksi merancang sistem AI komunal untuk kerja bersama, pengetahuan, dan tempat kerjanya digunakan. Kami menghubungkan catatan bersama, alat kerja, dan pengamatan lapangan menjadi pekerjaan yang tetap dapat diarahkan manusia.\n\nETNOS adalah ruang percakapan menjadi pengetahuan yang kami rawat secara terbuka, sementara Aksara adalah pustakawan AI yang selalu menyertakan sumber dan tidak pernah mengambil suara menggantikan manusia.\n\nSitus ini berjalan langsung di atas Studio Situs v2 dan disiapkan untuk terhubung ke domain khusus abstraksi.tech.',
    website: 'https://abstraksi.tech',
    contacts: [
      { label: 'Domain target', value: 'https://abstraksi.tech' },
      { label: 'Rumah ETNOS', value: 'https://etnos.space' },
      { label: 'Kode sumber', value: 'https://github.com/yohn-maistre/etnos' },
    ],
    customDomainNote: 'abstraksi.tech',
    spaces: [
      {
        slug: 'flagship-abstraksi-terbuka',
        title: 'Ruang Terbuka Abstraksi',
        description: 'Catatan pengembangan ETNOS, Aksara, arsitektur lokal-pertama, dan Studio Situs v2.',
        visibility: 'public',
        admission: 'open',
        automation: true,
        openingTitle: 'Selamat datang di Ruang Terbuka Abstraksi',
        openingPost:
          'Halo, saya Aksara (pustakawan AI). Ruang ini memuat catatan terbuka seputar ETNOS, pustakawan AI komunal, dan perangkat lunak yang bisa dijalankan di server sendiri. Fitur atau alur kerja apa yang paling ingin Anda uji pada rilis alfa ini?',
      },
    ],
    situsConfig: {
      version: 1,
      name: 'abstraksi',
      shortName: 'ABSTRAKSI',
      bilingual: true,
      pages: ['karya', 'pustaka', 'kontak'],
      template: 'kampus',
      theme: { primary: 'grafit', accent: 'tanah', fonts: 'geist' },
      navigation: [
        { block: 'tentang', label: 'Tentang' },
        { block: 'tautan', label: 'Karya' },
        { block: 'kegiatan', label: 'Catatan' },
        { block: 'kontak', label: 'Kontak' },
      ],
      blocks: [
        {
          id: 'pembuka',
          type: 'hero',
          title: 'Abstraksi',
          text: 'Kecerdasan dalam konteks. Sistem AI komunal untuk kerja bersama, pengetahuan, dan tempatnya digunakan.',
          image: 'none',
        },
        { id: 'tentang', type: 'tentang', title: 'Tentang Abstraksi' },
        {
          id: 'tautan',
          type: 'tautan',
          title: 'Karya & Tautan Utama',
          items: [
            {
              label: 'ETNOS untuk Tanah Papua',
              url: 'https://etnos.space',
              note: 'Ruang percakapan terbuka yang menyusun Kamus dan Ensiklopedia bersama.',
              primary: true,
            },
            {
              label: 'Domain khusus abstraksi.tech',
              url: 'https://abstraksi.tech',
              note: 'Situs resmi Abstraksi yang disiapkan langsung melalui Studio Situs v2.',
            },
            {
              label: 'Kode sumber terbuka ETNOS',
              url: 'https://github.com/yohn-maistre/etnos',
              note: 'Lisensi AGPL-3.0, siap dipasang di Cloudflare maupun server sendiri.',
            },
            {
              label: 'Pustakawan Aksara',
              url: 'https://etnos.space/aksara',
              note: 'Pustakawan AI terbuka dengan sumber rujukan jelas tanpa hak suara.',
            },
          ],
        },
        { id: 'kegiatan', type: 'kegiatan', title: 'Catatan & Perkembangan', limit: 6 },
        { id: 'komunitas', type: 'komunitas', title: 'Ruang Terbuka' },
        { id: 'kontak', type: 'kontak', title: 'Kontak & Domain' },
      ],
    },
  },
  {
    slug: 'alumni-as',
    title: 'Alumni AS',
    description: 'Jejaring terbuka sahabat, mahasiswa, dan alumni asal Tanah Papua yang pernah atau sedang studi di Amerika Serikat.',
    kind: 'collective',
    about:
      'Alumni AS adalah ruang percontohan terbuka lintas angkatan bagi mahasiswa, alumni, dan sahabat asal Tanah Papua yang menempuh pendidikan di Amerika Serikat. Di sini anggota berbagi panduan beasiswa, persiapan aplikasi kampus, kehidupan rantau, dan catatan jejaring.\n\nRuang ini merupakan inisiatif uji coba terbuka antar-sahabat dan alumni, bukan kanal resmi pengurus organisasi tertentu.',
    website: 'https://etnos.space',
    contacts: [
      { label: 'Beranda ETNOS', value: 'https://etnos.space' },
      { label: 'Ruang Kampus & Beasiswa', value: 'https://etnos.space/communities' },
    ],
    spaces: [
      {
        slug: 'flagship-alumni-as-publik',
        title: 'Jejaring & Beasiswa Alumni AS',
        description: 'Tanya jawab terbuka seputar beasiswa, kampus di Amerika Serikat, persiapan bahasa, dan jejaring diaspora.',
        visibility: 'public',
        admission: 'open',
        automation: true,
        openingTitle: 'Panduan awal studi di Amerika Serikat dan perkenalan lintas angkatan',
        openingPost:
          'Halo, saya Aksara (pustakawan AI). Ruang publik Alumni AS terbuka untuk bertanya tentang persiapan aplikasi kampus, beasiswa, dan pengalaman adaptasi studi di Amerika Serikat. Dari kampus atau jurusan mana Anda pernah menempuh studi, atau topik persiapan apa yang sedang Anda cari?',
      },
      {
        slug: 'flagship-alumni-as-internal',
        title: 'Ruang Pengurus & Alumni AS',
        description: 'Ruang internal khusus anggota terdaftar di Server bersama untuk koordinasi kegiatan dan catatan internal.',
        visibility: 'listed-private',
        admission: 'approval',
        automation: false,
      },
    ],
    situsConfig: {
      version: 1,
      name: 'alumni-as',
      shortName: 'ALUMNI AS',
      bilingual: true,
      pages: ['karya', 'pustaka', 'kontak'],
      template: 'poster',
      theme: { primary: 'biru', accent: 'kunyit', fonts: 'geist' },
      navigation: [
        { block: 'tentang', label: 'Tentang' },
        { block: 'tautan', label: 'Panduan' },
        { block: 'komunitas', label: 'Ruang' },
        { block: 'kontak', label: 'Kontak' },
      ],
      blocks: [
        {
          id: 'pembuka',
          type: 'hero',
          title: 'Alumni AS',
          text: 'Jejaring terbuka sahabat, mahasiswa, dan alumni asal Tanah Papua di Amerika Serikat.',
          image: 'none',
        },
        { id: 'tentang', type: 'tentang', title: 'Tentang Jejaring Ini' },
        {
          id: 'tautan',
          type: 'tautan',
          title: 'Tautan & Aksi Cepat',
          items: [
            {
              label: 'Buka ruang publik Alumni AS',
              url: 'https://etnos.space/communities',
              note: 'Diskusi terbuka seputar aplikasi kampus, beasiswa, dan pengalaman rantau.',
              primary: true,
            },
            {
              label: 'Jelajahi Ensiklopedia Tanah Papua',
              url: 'https://etnos.space/ensiklopedia',
              note: 'Kumpulan pengetahuan bersama yang diperiksa oleh komunitas.',
            },
            {
              label: 'Mulai bergabung di ETNOS',
              url: 'https://etnos.space/mulai',
              note: 'Pilih wilayah, bahasa, dan ruang minat Anda dalam satu menit.',
            },
          ],
        },
        { id: 'kegiatan', type: 'kegiatan', title: 'Kabar & Diskusi Terbaru', limit: 6 },
        { id: 'komunitas', type: 'komunitas', title: 'Ruang Terbuka' },
        { id: 'kontak', type: 'kontak', title: 'Kontak Jejaring' },
      ],
    },
  },
] as const
