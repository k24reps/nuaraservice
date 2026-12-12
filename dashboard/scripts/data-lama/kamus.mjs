/**
 * Kamus data lama (L-104): merek per keluarga perangkat, aturan jenis kerusakan per chip keluhan, aturan jenis part.
 * Pola dicocokkan ke teks normal (huruf kecil, a-z0-9, spasi tunggal). "Kuat" = nyaris tak punya arti lain (yakin);
 * "lemah" = hanya kandidat, nilainya dibiarkan kosong (P51.2).
 */

export const KELUARGA = Object.freeze({ LAPTOP: 'laptop', HP: 'hp', RT: 'rt', PRINTER: 'printer' });

/**
 * Salinan `DEFAULT_COMPLAINTS_BY_CATEGORY` (src/lib/business/complaints.ts). Skrip Node biasa tidak bisa
 * mengimpor TypeScript, jadi dijaga tes kesamaan di data-lama.test.mjs: kalau daftar di aplikasi berubah,
 * tes gagal sampai salinan dan aturan di bawah disesuaikan.
 */
export const KELUHAN_BAWAAN = Object.freeze({
  'Laptop/PC': [
    'Mati total atau black screen',
    'Motherboard atau IC bermasalah',
    'LCD/layar rusak',
    'Keyboard rusak',
    'Baterai drop',
    'Upgrade SSD atau RAM',
    'Bersihkan debu dan ganti thermal paste',
  ],
  HP: [
    'LCD/touchscreen pecah atau blank',
    'Baterai boros atau kembung',
    'Port charger tidak masuk',
    'Bootloop atau restart sendiri',
  ],
  'Elektronik rumah tangga': [
    'TV mati total',
    'TV ada suara tapi tidak ada gambar',
    'TV layar bergaris',
    'Mesin cuci bermasalah (modul/kelistrikan)',
    'Kulkas bermasalah (modul/kelistrikan)',
  ],
});

/**
 * Merek. `famili` = keluarga perangkat yang boleh memilihnya: "HP" hanya di laptop dan printer, karena di kategori
 * ponsel itu berarti handphone. `kata` cocok sebagai kata utuh, `pola` = regex, `lemah` = nomor seri tanpa nama merek.
 */
export const MEREK = [
  { nama: 'Samsung', famili: ['hp', 'laptop', 'rt', 'printer'], kata: ['samsung', 'galaxy'] },
  {
    nama: 'Xiaomi',
    famili: ['hp', 'rt', 'laptop'],
    kata: ['xiaomi', 'redmi', 'poco', 'mi pad', 'mipad'],
    pola: [/\bmi\s?\d{1,2}\b/, /\bredmi\d/],
  },
  { nama: 'Oppo', famili: ['hp'], kata: ['oppo'], pola: [/\breno\s?\d/] },
  { nama: 'Vivo', famili: ['hp'], kata: ['vivo'] },
  { nama: 'Realme', famili: ['hp'], kata: ['realme', 'real me'] },
  { nama: 'Infinix', famili: ['hp', 'laptop'], kata: ['infinix', 'inbook'] },
  { nama: 'Tecno', famili: ['hp'], kata: ['tecno'] },
  { nama: 'Itel', famili: ['hp'], kata: ['itel'] },
  {
    nama: 'Apple',
    famili: ['hp', 'laptop'],
    kata: ['apple', 'iphone', 'ipad', 'macbook', 'mac book', 'imac', 'ipod'],
    pola: [/\biphone\d/],
  },
  { nama: 'Huawei', famili: ['hp', 'laptop'], kata: ['huawei', 'matebook'] },
  { nama: 'Honor', famili: ['hp'], kata: ['honor'] },
  { nama: 'Asus', famili: ['hp', 'laptop'], kata: ['asus', 'zenfone', 'rog phone', 'vivobook', 'zenbook', 'expertbook', 'rog', 'tuf'] },
  { nama: 'Nokia', famili: ['hp'], kata: ['nokia'] },
  { nama: 'Sony', famili: ['hp', 'rt', 'laptop'], kata: ['sony', 'xperia', 'vaio', 'bravia'] },
  { nama: 'Google', famili: ['hp'], kata: ['google', 'pixel'] },
  { nama: 'OnePlus', famili: ['hp'], kata: ['oneplus', 'one plus'] },
  { nama: 'Motorola', famili: ['hp'], kata: ['motorola', 'moto'] },
  { nama: 'Advan', famili: ['hp', 'laptop'], kata: ['advan', 'workplus'] },
  { nama: 'Evercoss', famili: ['hp'], kata: ['evercoss'] },
  { nama: 'ZTE', famili: ['hp'], kata: ['zte', 'nubia'] },
  { nama: 'Lenovo', famili: ['laptop', 'hp'], kata: ['lenovo', 'ideapad', 'thinkpad', 'thinkbook', 'legion', 'yoga', 'loq'] },
  { nama: 'Acer', famili: ['laptop'], kata: ['acer', 'aspire', 'nitro', 'predator', 'swift', 'travelmate'] },
  { nama: 'Dell', famili: ['laptop'], kata: ['dell', 'inspiron', 'latitude', 'xps', 'vostro', 'alienware'] },
  {
    nama: 'HP',
    famili: ['laptop', 'printer'],
    kata: ['hp', 'hewlett packard', 'pavilion', 'probook', 'elitebook', 'omen', 'victus', 'spectre', 'deskjet', 'laserjet', 'officejet', 'smart tank'],
  },
  { nama: 'MSI', famili: ['laptop'], kata: ['msi'] },
  { nama: 'Axioo', famili: ['laptop'], kata: ['axioo', 'mybook'] },
  { nama: 'Toshiba', famili: ['laptop', 'rt'], kata: ['toshiba', 'satellite'] },
  { nama: 'Zyrex', famili: ['laptop'], kata: ['zyrex'] },
  { nama: 'Gigabyte', famili: ['laptop'], kata: ['gigabyte', 'aorus'] },
  { nama: 'Razer', famili: ['laptop'], kata: ['razer'] },
  { nama: 'Microsoft', famili: ['laptop'], kata: ['microsoft', 'surface'] },
  { nama: 'Fujitsu', famili: ['laptop'], kata: ['fujitsu'] },
  { nama: 'LG', famili: ['rt', 'laptop', 'hp'], kata: ['lg'] },
  { nama: 'Sharp', famili: ['rt'], kata: ['sharp'] },
  { nama: 'Panasonic', famili: ['rt', 'printer'], kata: ['panasonic'] },
  { nama: 'Polytron', famili: ['rt'], kata: ['polytron'] },
  { nama: 'Changhong', famili: ['rt'], kata: ['changhong'] },
  { nama: 'TCL', famili: ['rt'], kata: ['tcl'] },
  { nama: 'Hisense', famili: ['rt'], kata: ['hisense'] },
  { nama: 'Aqua', famili: ['rt'], kata: ['aqua'] },
  { nama: 'Sanyo', famili: ['rt'], kata: ['sanyo'] },
  { nama: 'Akari', famili: ['rt'], kata: ['akari'] },
  { nama: 'Coocaa', famili: ['rt'], kata: ['coocaa'] },
  { nama: 'Philips', famili: ['rt'], kata: ['philips'] },
  { nama: 'Electrolux', famili: ['rt'], kata: ['electrolux'] },
  { nama: 'Modena', famili: ['rt'], kata: ['modena'] },
  { nama: 'Midea', famili: ['rt'], kata: ['midea'] },
  { nama: 'Haier', famili: ['rt'], kata: ['haier'] },
  { nama: 'Denpoo', famili: ['rt'], kata: ['denpoo'] },
  { nama: 'Cosmos', famili: ['rt'], kata: ['cosmos'] },
  { nama: 'Maspion', famili: ['rt'], kata: ['maspion'] },
  { nama: 'Miyako', famili: ['rt'], kata: ['miyako'] },
  { nama: 'Sanken', famili: ['rt'], kata: ['sanken'] },
  { nama: 'Konka', famili: ['rt'], kata: ['konka'] },
  { nama: 'Skyworth', famili: ['rt'], kata: ['skyworth'] },
  { nama: 'Aiwa', famili: ['rt'], kata: ['aiwa'] },
  { nama: 'Hitachi', famili: ['rt'], kata: ['hitachi'] },
  { nama: 'Mitsubishi', famili: ['rt'], kata: ['mitsubishi'] },
  { nama: 'Daikin', famili: ['rt'], kata: ['daikin'] },
  { nama: 'Epson', famili: ['printer'], kata: ['epson', 'ecotank'], lemah: [/\bl\d{3,4}\b/] },
  { nama: 'Canon', famili: ['printer'], kata: ['canon', 'pixma'], lemah: [/\bg\d{4}\b/, /\bmp\d{3}\b/] },
  { nama: 'Brother', famili: ['printer'], kata: ['brother'] },
  { nama: 'Ricoh', famili: ['printer'], kata: ['ricoh'] },
  { nama: 'Xerox', famili: ['printer'], kata: ['xerox', 'fuji xerox'] },
  { nama: 'Lexmark', famili: ['printer'], kata: ['lexmark'] },
  { nama: 'Kyocera', famili: ['printer'], kata: ['kyocera'] },
];

const TV = /\b(tv|televisi|led tv|smart tv)\b/;

/** `dan(a, b)`: kedua pola harus cocok (perangkat DAN gejalanya). */
const dan = (...pola) => pola;

/**
 * Aturan jenis kerusakan per chip bawaan, kuncinya teks chip persis; satu alternatif = regex atau `dan(...)`.
 * Chip kustom Pemilik dicocokkan umum oleh `cocokUmum` (pemetaan.mjs); potongan keluhan yang sama dengan teks
 * chip selalu kuat, apa pun isi tabel ini.
 */
export const ATURAN_KERUSAKAN = {
  'Mati total atau black screen': {
    kuat: [/mati total|black ?screen|blank ?screen|layar hitam|\b(tidak|gak|ga|nggak|tak) (mau |bisa )?(hidup|nyala|menyala)\b/],
    lemah: [/\bmati\b|\bblank\b|no display|tidak ada tampilan|no power/],
  },
  'Motherboard atau IC bermasalah': {
    kuat: [/mother ?board|\bmobo\b|\bmb\b|\bic\b|chipset|\bbga\b|reball|reflow/],
    lemah: [/\bshort\b|korslet|\bbios\b|kena air|terkena air|tumpah|disiram|mesin mati/],
  },
  'LCD/layar rusak': {
    kuat: [/\blcd\b|layar (pecah|retak|rusak|bergaris|belang|bergetar|berkedip|bintik)|screen (pecah|rusak|retak)|bergaris/],
    lemah: [/\blayar\b|\bscreen\b|display|\bgaris\b|belang|flicker|\bpanel\b/],
  },
  'Keyboard rusak': {
    kuat: [/keyboard|keybord|kibor|keyboar/],
    lemah: [/tombol|\bkeys?\b|ngetik|typing/],
  },
  'Baterai drop': {
    kuat: [/\b(baterai|bateri|baterei|batere|batre|battery)\b/],
    lemah: [/\bdrop\b|cepat habis|boros/],
  },
  'Upgrade SSD atau RAM': {
    kuat: [/\bssd\b|\bram\b|nvme|upgrade|tambah (ram|memori|memory)|\bm 2\b/],
    lemah: [/lemot|lambat|lelet|hard ?disk|\bhdd\b|storage|memori|memory/],
  },
  'Bersihkan debu dan ganti thermal paste': {
    kuat: [/thermal|\bpaste\b|\bpasta\b|\bdebu\b|bersih|cleaning|(servis|service) rutin|maintenance/],
    lemah: [/\bpanas\b|overheat|kipas|\bfan\b|berisik|\bsuhu\b/],
  },
  'LCD/touchscreen pecah atau blank': {
    kuat: [/\blcd\b|touch ?screen|layar (pecah|retak|rusak|blank|bergaris|belang|hijau|ghost)|ghost touch|\bts\b/],
    lemah: [/pecah|retak|\bblank\b|\bgaris\b|\blayar\b|display|\bkaca\b/],
  },
  'Baterai boros atau kembung': {
    kuat: [/\b(baterai|bateri|baterei|batere|batre|battery)\b/],
    lemah: [/boros|kembung|cepat habis|\bdrop\b|cepat low/],
  },
  'Port charger tidak masuk': {
    kuat: [
      /port (charger|cas|charging|usb|type c|tipe c)|konektor (charger|cas|charging|usb)|\b(tidak|gak|ga|nggak|tak) (bisa |mau )?(cas|ngecas|charge|ngecharge|ke charge)\b|charger (tidak|gak|ga|nggak) masuk/,
    ],
    lemah: [/charger|\bcas\b|ngecas|charging|\busb\b|type c|tipe c|colokan/],
  },
  'Bootloop atau restart sendiri': {
    kuat: [/boot ?loop|bootlop|restart|reboot|(hang|stuck|nyangkut|mentok) (di )?logo/],
    lemah: [/\blogo\b|loading terus|mati sendiri|\bhang\b|nyangkut/],
  },
  'TV mati total': {
    kuat: [dan(TV, /mati total|\b(tidak|gak|ga|nggak|tak) (mau |bisa )?(hidup|nyala|menyala)\b/)],
    lemah: [dan(TV, /\bmati\b|standby|stanby|lampu (merah|standby)/)],
  },
  'TV ada suara tapi tidak ada gambar': {
    kuat: [
      dan(TV, /suara.*\b(tidak|gak|ga|nggak|tak|tanpa)\b.*gambar|gambar (hilang|blank|hitam)|\b(tidak|gak|ga|nggak|tak) ada gambar/),
    ],
    lemah: [dan(TV, /backlight|gelap|layar hitam|no picture/)],
  },
  'TV layar bergaris': {
    kuat: [dan(TV, /\bgaris\b|bergaris|belang|\blines?\b/)],
    lemah: [dan(TV, /bergetar|flicker|berkedip|bintik|pecah|retak|\bpanel\b/)],
  },
  'Mesin cuci bermasalah (modul/kelistrikan)': {
    kuat: [
      dan(
        /mesin cuci|washing machine|mesin basuh/,
        /modul|kelistrikan|korslet|\berror\b|\b(tidak|gak|ga|nggak|tak) (mau |bisa )?(hidup|nyala|menyala|berputar|muter|menguras|mengering|spin)\b/,
      ),
    ],
    lemah: [/mesin cuci|washing machine|mesin basuh/],
  },
  'Kulkas bermasalah (modul/kelistrikan)': {
    kuat: [
      dan(
        /kulkas|lemari es|freezer|refrigerator|showcase/,
        /modul|kelistrikan|korslet|\berror\b|kompresor|\b(tidak|gak|ga|nggak|tak) (mau |bisa )?(hidup|nyala|menyala|dingin)\b/,
      ),
    ],
    lemah: [/kulkas|lemari es|freezer|refrigerator|showcase/],
  },
};

/**
 * Jenis part pembelian luar. Satu baris bisa cocok ke beberapa jenis ("LCD dan baterai"): sisanya
 * jadi kandidat dan barisnya ragu. `kalahDari`: bila jenis yang disebut cocok juga, jenis ini
 * dibuang ("Port charger" mengalahkan "Charger", "LCD touchscreen" cukup "LCD").
 */
export const ATURAN_PART = [
  { jenis: 'LCD', kuat: [/\blcd\b|\blayar\b|\bdisplay\b|\boled\b|\bamoled\b|\bincell\b/], lemah: [/\bpanel\b|\bscreen\b|\bfullset\b/] },
  { jenis: 'Touchscreen', kuat: [/touch ?screen|\bts\b|digitizer/], kalahDari: ['LCD'] },
  { jenis: 'Baterai', kuat: [/\b(baterai|bateri|baterei|batere|batre|battery)\b/] },
  {
    jenis: 'Port charger',
    kuat: [/port (charger|cas|charging|usb|type c|tipe c)|konektor (charger|cas|usb)|board (charger|cas)|papan cas/],
    lemah: [/\bsoket\b|\bjack\b|\bport\b|konektor/],
  },
  { jenis: 'Charger', kuat: [/\bcharger\b|\badaptor\b|\badapter\b|\bcasan\b/], kalahDari: ['Port charger'] },
  { jenis: 'Kabel flexi', kuat: [/flexi|\bflex\b|fleksibel|\bfpc\b|kabel flat|flat cable/] },
  { jenis: 'SSD', kuat: [/\bssd\b|nvme|\bm 2\b/] },
  { jenis: 'RAM', kuat: [/\bram\b|sodimm|memori ram/] },
  { jenis: 'Harddisk', kuat: [/hard ?disk|\bhdd\b/] },
  { jenis: 'Keyboard', kuat: [/keyboard|keybord|kibor/] },
  { jenis: 'Touchpad', kuat: [/touchpad/] },
  { jenis: 'Speaker', kuat: [/speaker|spiker|buzzer/] },
  { jenis: 'Mic', kuat: [/\bmic\b|mikrofon|microphone/] },
  { jenis: 'Kamera', kuat: [/kamera|camera/], lemah: [/\bcam\b/] },
  { jenis: 'Thermal paste', kuat: [/thermal|\bpaste\b|\bpasta\b|thermal pad/] },
  { jenis: 'Kipas', kuat: [/kipas|\bfan\b|cooling fan/] },
  { jenis: 'Motherboard', kuat: [/mother ?board|\bmobo\b|\bmb\b|mainboard|logic board/], lemah: [/\bmesin\b/] },
  { jenis: 'IC', kuat: [/\bic (power|emmc|charger|audio|display|backlight|bios|cpu|ram|cas)\b/], lemah: [/\bic\b/] },
  { jenis: 'Backlight', kuat: [/backlight|lampu (latar|layar)|strip led|led strip|inverter/] },
  { jenis: 'Modul', kuat: [/\bmodul\b|\bt ?con\b/] },
  { jenis: 'Kompresor', kuat: [/kompresor|compressor/] },
  { jenis: 'Kapasitor', kuat: [/kapasitor|capacitor/] },
  { jenis: 'Casing', kuat: [/casing|housing|\bbezel\b|backdoor|back ?cover|tutup belakang|\bframe\b/] },
  { jenis: 'Engsel', kuat: [/engsel|hinge/] },
];
