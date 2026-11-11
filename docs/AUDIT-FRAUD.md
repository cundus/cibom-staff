# Audit celah fraud CIBOM Staff

Tanggal: 10 November 2026.

## Kesimpulan dan batas pemeriksaan

Ada jalur penyalahgunaan yang memungkinkan staff mengambil uang atau barang sambil menghasilkan selisih kas nol di aplikasi. Risiko utama berasal dari data harga, pengeluaran, pembayaran, stok, dan kas yang diisi oleh pihak yang sama tanpa konfirmasi independen.

Audit mencakup source code API, autentikasi, schema dan migrasi database, halaman kasir/buka/tutup shift, laporan, dan pengujian yang tersedia. Temuan menunjukkan kemampuan sistem, bukan bukti bahwa fraud sudah terjadi. Kontrol manual di luar aplikasi belum diperiksa; jika ada, kontrol itu dapat mengurangi risiko. Tidak dilakukan pentest deployment, akses database bisnis, atau perubahan kode aplikasi.

Severity di bawah berdasarkan kemungkinan kerugian bisnis dan kemampuan menghentikan penyalahgunaan. Enam temuan tinggi dan dua sedang. Beberapa perilaku memang merupakan fitur yang disengaja; fitur tersebut tetap meninggalkan celah kontrol fraud.

## F01 — Tinggi: Pengeluaran sepihak langsung mengurangi kewajiban kas

**Bukti:** `src/app/api/shifts/[id]/expenses/route.ts:20-42`, `src/lib/validation.ts:112-119`, `src/app/api/shifts/[id]/close/route.ts:102-115`, `src/lib/shift-cash.ts:1-7`.

Staff pemilik shift cukup mengirim keterangan dan nominal untuk membuat pengeluaran. Tidak ada bukti pembayaran, persetujuan, kategori yang dikendalikan admin, atau status verifikasi. Seluruh pengeluaran langsung dikurangkan dari kas seharusnya.

**Skenario:** modal Rp100.000 dan penjualan tunai Rp500.000 seharusnya menghasilkan Rp600.000. Staff mengambil Rp100.000 lalu mencatat pengeluaran fiktif Rp100.000. Uang tersisa Rp500.000, kas seharusnya menjadi Rp500.000, dan selisih kas tercatat nol. Pengeluaran tetap terlihat pada laporan, tetapi aplikasi tidak membedakan pengeluaran sah dengan pengakuan sepihak.

**Perbaikan:** pisahkan pengajuan pengeluaran dari pengeluaran terverifikasi. Wajibkan bukti dan persetujuan pihak lain, khususnya nominal besar; hanya pengeluaran yang disetujui boleh menurunkan kewajiban setor final. Tetapkan batas dan notifikasi pengeluaran berulang.

## F02 — Tinggi: Harga transaksi dapat diturunkan oleh staff saat buka shift

**Bukti:** `src/app/api/shifts/route.ts:73-82` tidak mengambil harga master; `src/app/api/shifts/route.ts:104-114` menyimpan `item.unitPrice` dari request. Harga ini dipakai menghitung transaksi pada `src/app/api/shifts/[id]/transactions/route.ts:102-121`. Form memang menyediakan perubahan harga pada `src/app/(app)/shift/open/open-shift-form.tsx:658-662`.

Harga master produk tidak menjadi batas harga yang ditegakkan server. Validasi hanya membatasi harga ke rentang Rp100 sampai Rp10 juta.

**Skenario:** produk seharga resmi Rp5.000 dimasukkan ke shift dengan harga Rp1.000. Staff menjual 10 unit pada pelanggan dengan harga resmi dan menerima Rp50.000, sementara aplikasi hanya menuntut Rp10.000. Selisih Rp40.000 dapat diambil sambil menjaga stok terjual dan rekonsiliasi kas aplikasi tetap konsisten.

**Perbaikan:** ambil harga resmi dari database di server. Jika variasi harga dibutuhkan, gunakan daftar harga cabang atau perubahan harga dengan persetujuan admin dan riwayat alasan, pelaku, serta nilai sebelum/sesudah. Mengunci input di UI saja tidak cukup.

## F03 — Tinggi: Label QRIS diterima sebagai penjualan tanpa bukti dana masuk

**Bukti:** `src/app/api/shifts/[id]/transactions/route.ts:124-148`, `src/db/schema.ts:174-201`, `src/app/api/shifts/[id]/close/route.ts:75-86`.

Metode pembayaran berasal dari request. Untuk QRIS, server otomatis mengisi `cashReceived` sebesar total dan langsung menyimpan transaksi. Tidak ada identitas pembayaran provider, status pending/settled, atau verifikasi penerimaan dana pada alur yang diperiksa. Penjualan QRIS tidak menambah kas tunai yang harus ada.

**Skenario:** pelanggan membayar tunai Rp50.000, tetapi staff mencatat QRIS dan mengambil uangnya. Stok tetap berkurang dan omzet tetap muncul; kas tunai seharusnya tidak bertambah. Skenario lain adalah pembayaran QRIS tidak pernah masuk, tetapi barang tetap diserahkan dan aplikasi menganggap transaksi selesai.

**Perbaikan:** cocokkan pembayaran dengan transaksi merchant resmi melalui provider/webhook terverifikasi atau rekonsiliasi mutasi oleh admin. Pisahkan QRIS yang baru dilaporkan staff dari pembayaran yang sudah diverifikasi. Rekonsiliasi harus mencocokkan referensi dan nominal, bukan hanya total harian.

## F04 — Tinggi: Stok fisik, modal, dan setoran tidak direkonsiliasi secara independen

**Bukti:** `src/app/api/shifts/route.ts:94-114`, `src/lib/validation.ts:85-110,121-128`, `src/app/api/shifts/[id]/close/route.ts:88-130`, `src/app/(app)/shift/close/page.tsx:170-210`, `src/app/(app)/shift/close/close-shift-form.tsx:111-120`.

Staff menentukan stok awal dan modal sendiri. Sisa stok hanya dihitung sebagai stok awal dikurangi penjualan tercatat. Penutupan menerima nominal kas dan catatan; tidak meminta stok fisik akhir atau konfirmasi penerimaan uang oleh pihak lain. UI bahkan menyediakan tombol untuk menyalin kas seharusnya sebagai pengakuan uang fisik.

**Skenario barang:** staff menerima 100 unit, memasukkan stok awal 80 unit, kemudian menjual 20 unit di luar aplikasi. Tidak ada catatan serah-terima stok independen untuk menemukan kekurangannya. Alternatifnya, sebagian penjualan tidak dicatat; aplikasi tetap menampilkan barang tersebut sebagai sisa tanpa meminta hitung fisik.

**Skenario kas:** uang nyata kurang, tetapi staff mengisi `closingCash` sama dengan angka sistem. Selisih menjadi nol tanpa aplikasi mengetahui apakah uang itu benar-benar dihitung atau diserahkan.

**Perbaikan:** catat distribusi stok dan modal dari admin/gudang; lakukan hitung fisik akhir beserta retur, rusak, dan kehilangan. Bedakan penutupan oleh staff dengan penyelesaian yang dikonfirmasi penerima setoran. Hitung selisih stok dan setoran dari sumber independen. Menghapus tombol salin saja tidak menyelesaikan masalah.

## F05 — Tinggi: Staff dengan shift aktif tidak dapat segera dinonaktifkan

**Bukti:** `src/app/api/admin/staff/[id]/route.ts:87-99`. Alur transaksi hanya mensyaratkan akun aktif dan shift milik staff yang masih terbuka.

Permintaan admin untuk menonaktifkan akun ditolak dengan status 409 apabila staff masih memiliki shift terbuka. Tidak ada alur pembekuan darurat pada endpoint yang tersedia.

**Skenario:** saat diketahui ada penyalahgunaan atau akun dicuri, admin diminta menunggu staff menutup shift. Staff dapat mempertahankan shift terbuka sambil terus memasukkan transaksi atau pengeluaran palsu. F06 membuat reset password juga tidak cukup untuk menghentikan sesi yang sudah ada.

**Perbaikan:** izinkan penonaktifan/pembekuan segera tanpa menutup atau menghapus catatan shift. Sediakan prosedur admin untuk mengambil alih rekonsiliasi shift yang dibekukan dan catat alasannya.

## F06 — Tinggi: Reset password dan logout tidak mencabut sesi lama

**Bukti:** `src/lib/auth.ts:10,20-28,45-61,65-76`, `src/app/api/admin/staff/[id]/route.ts:121-134`, `src/app/api/auth/logout/route.ts:4-7`.

JWT berumur tujuh hari dan identitas sesi hanya memuat user ID tanpa versi sesi atau pencabutan di server. Reset password mengganti hash password tetapi tidak memengaruhi validitas JWT. Logout hanya menghapus cookie dari browser yang mengirim permintaan.

**Skenario:** seseorang sudah memiliki cookie sesi yang valid, misalnya dari perangkat staff yang pernah diaksesnya. Setelah admin mengganti password, cookie itu masih dapat digunakan sampai kedaluwarsa selama akun aktif. Salinan cookie juga tetap berlaku setelah logout. Penonaktifan memang diperiksa ulang pada request, tetapi F05 menghalanginya ketika shift masih aktif.

**Perbaikan:** gunakan sesi server yang bisa dicabut atau versi sesi pada akun yang diperiksa setiap request. Reset password harus mencabut sesi lama; logout harus mencabut sesi terkait, dan admin perlu aksi cabut semua sesi.

## F07 — Sedang: Login membocorkan keberadaan akun dan tidak membatasi percobaan di aplikasi

**Bukti:** `src/app/api/auth/login/route.ts:38-61`, `src/lib/validation.ts:3-6,54-58`. Tidak ditemukan pembatas percobaan login pada source aplikasi atau konfigurasi yang diperiksa.

Respons berbeda membedakan akun tidak ditemukan, akun nonaktif, dan password salah. Penyerang dapat mengumpulkan identitas akun kemudian mencoba password berulang. Password staff dapat berupa enam karakter. Pembatasan pada reverse proxy atau layanan hosting belum diverifikasi, sehingga ketiadaan pembatasan end-to-end belum dapat dipastikan.

**Perbaikan:** gunakan respons login generik, pembatas percobaan per akun dan IP, penundaan bertahap, pencatatan anomali, dan kebijakan password yang lebih kuat. Pertimbangkan MFA khususnya untuk admin.

## F08 — Sedang: Perubahan master dan akun tidak memiliki jejak audit perubahan

**Bukti:** `src/app/api/admin/staff/[id]/route.ts:121-143`, `src/app/api/admin/products/[id]/route.ts:65-81`, `src/db/schema.ts:19-92`, serta penggunaan nama staff/cabang saat ekspor di `src/app/api/admin/reports/export/route.ts:46-63`.

Pembuatan produk/cabang menyimpan `createdById`, tetapi perubahan selanjutnya hanya mengganti nilai dan waktu pembaruan. Tidak ditemukan catatan perubahan yang menyimpan admin pelaku, nilai lama, nilai baru, dan alasan. Laporan historis mengambil nama staff/cabang dari master yang berlaku saat ini.

**Skenario:** admin yang menyalahgunakan haknya, atau penyerang dengan sesi admin, mengganti identitas staff/cabang atau data master lalu mengembalikannya. Sulit menentukan siapa yang mengubah apa berdasarkan database aplikasi. Penggantian nama juga mengubah label yang terlihat saat laporan lama diekspor ulang. Snapshot nama/harga produk di item transaksi sudah membantu menjaga sebagian histori transaksi.

**Perbaikan:** buat audit log append-only untuk perubahan akun, hak akses, cabang, produk, persetujuan, dan sesi. Simpan actor ID, target ID, waktu, alasan, dan perubahan nilai. Batasi kemampuan mengubah/menghapus log; tampilkan ID yang stabil pada laporan investigasi.

## Observasi tambahan yang bergantung aturan operasional

- Semua akun login dapat membuat produk dan cabang aktif (`src/app/api/products/route.ts:13-43`, `src/app/api/branches/route.ts:14-43`); dokumentasi menyatakan ini fitur sengaja. Staff juga dapat memilih cabang aktif mana pun saat membuka shift. Jika cabang atau produk harus disetujui owner atau staff dibatasi cabang, aturan itu belum ditegakkan. Pertimbangkan pengajuan master berstatus pending dan penugasan cabang; jangan menganggap lokasi pada laporan sebagai bukti kehadiran fisik.
- Transaksi dan pengeluaran belum memiliki idempotency key. Pengiriman ulang dapat membuat catatan ganda; ini terutama risiko integritas dan duplikasi, bukan bukti jalur pencurian tersendiri.
- `getShiftDetail` membatasi daftar transaksi ke 200 (`src/queries/shifts.ts`, `getShiftDetail`). Total dihitung dari seluruh transaksi, tetapi investigasi harus memakai ekspor yang lengkap agar tidak melewatkan transaksi lama dalam shift yang panjang.

## Kontrol yang sudah ada

- Endpoint admin memeriksa role di server, dan pembuatan staff menetapkan role `STAFF` dari server.
- Pembuatan transaksi, pengeluaran, dan penutupan memeriksa kepemilikan shift dan status `OPEN`.
- Detail shift menolak staff yang bukan pemilik sebelum merender halaman (`src/app/(app)/shifts/[id]/page.tsx:46-52`).
- Transaksi, pengeluaran, dan penutupan memakai lock baris shift yang sama. Pembaruan stok juga memeriksa batas stok.
- Satu shift aktif per staff dijaga partial unique index.
- Jumlah barang dan nominal divalidasi; total penjualan dihitung di server dari harga snapshot, bukan total request. F02 tetap berlaku karena asal harga snapshot dipercaya dari staff.
- Password di-hash dengan bcrypt; JWT diverifikasi tanda tangannya dan akun nonaktif diperiksa ulang.

Kontrol tersebut dinilai dari pembacaan kode; tidak dilakukan klaim bahwa semuanya telah lulus pengujian HTTP end-to-end dalam audit ini.

## Validasi yang dijalankan

Pemeriksaan lokal menggunakan fungsi Zod dan perhitungan kas asli lewat `node --import tsx`; tanpa koneksi database. Enam assertion lulus:

1. Harga shift Rp100 diterima schema.
2. Request QRIS tanpa referensi pembayaran dan dengan `cashReceived: 0` diterima schema.
3. Pengeluaran tanpa bukti/persetujuan diterima schema.
4. Penutupan tanpa hitung stok fisik/bukti setoran diterima schema.
5. Pengeluaran fiktif Rp100.000 dapat menghasilkan selisih nol pada contoh F01.
6. Penjualan yang diklasifikasikan QRIS tidak menambah kas fisik yang dihitung sistem.

Hasil schema bukan pengujian HTTP; perilaku penyimpanan dan penghitungan ditelusuri pada handler yang dirujuk. Pengujian integrasi dalam folder `tests` dibaca, tetapi tidak dijalankan karena memerlukan database dan server serta menulis data uji. Tidak dilakukan pengujian terhadap produksi atau pemeriksaan kerentanan dependency.

## Urutan penanganan

1. Tutup tiga jalur kerugian langsung: F01 pengeluaran, F02 harga, dan F03 QRIS.
2. Sediakan pembekuan akun dan pencabutan sesi: F05–F06.
3. Tambahkan serah-terima stok/modal dan verifikasi setoran: F04.
4. Lengkapi pembatasan login serta audit log: F07–F08.

Indikator penelusuran data yang relevan: harga shift jauh di bawah harga resmi, pengeluaran besar atau berulang mendekati tutup shift, QRIS tanpa pasangan mutasi, selisih kas selalu nol tanpa bukti setor, dan stok sisa tinggi tanpa retur fisik. Indikator memerlukan pemeriksaan bukti; tidak otomatis membuktikan fraud.
