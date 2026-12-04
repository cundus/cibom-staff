# Mini-PRD — Fase 1: Hardening Operasional

Tanggal: 4 Desember 2026  
Status: Siap diturunkan ke [`TASKS-FASE1-HARDENING.md`](../TASKS-FASE1-HARDENING.md)  
Dokumen sumber: [`brainstorm.md`](brainstorm.md), [`client-questions.md`](client-questions.md)

---

## 1. Latar Belakang & Tujuan

Sebelum masuk ke modul Produksi (Fase 2) dan Akuntansi End-to-End (Fase 3), alur operasional harian di outlet/gerobak harus benar-benar solid. Masalah utama di lapangan saat ini:
- Staff masih menginput stok awal shift secara manual sehingga sering terjadi *miss stock* dan membuka celah manipulasi stok (`F04`).
- Staff dirotasi antar cabang dengan interval tidak menentu (mostly `1 cabang = 1 shift = 1 setoran`).
- Restock di tengah shift sering terjadi, tetapi belum punya alur pencatatan terpisah dari stok awal.
- Salah pilih metode pembayaran (`Tunai ↔ QRIS`) sering terjadi saat ramai; butuh koreksi cepat oleh staff tanpa membuka celah fraud (`F03`).
- Bukti foto QRIS & pengeluaran tertentu belum tercatat (`L15`), staff masih bisa membuat master produk/cabang bebas (`F02`), dan setoran H+1 belum memisahkan tanggal shift dengan tanggal uang diterima.

**Tujuan Fase 1:** Menutup seluruh celah operasional outlet di atas, merapikan existing flow, serta menyiapkan fondasi data alokasi stok yang siap disambungkan ke *Stock Batch / FIFO* di Fase 2 tanpa rombak ulang.

---

## 2. Ruang Lingkup

### In-Scope (Dikerjakan di Fase 1)
1. **Alokasi Stok Harian (Model 2 Pintu) & Override Admin/Owner** — menggantikan input stok manual staff saat buka shift.
2. **Lapor Selisih Terima Stok** — stok kasir tetap mengikuti angka Admin sampai Admin menyetujui penyesuaian.
3. **Fallback Buka Shift Manual** — darurat bila Admin belum sempat input alokasi, dengan penanda anomali.
4. **Restock Tengah Shift (2 Arah)** — Admin bisa kirim langsung & Staff bisa mengajukan *Request Restock* dari HP.
5. **Retur Sisa ke Dapur & Waste saat Tutup Shift** — verifikasi retur bersamaan dengan verifikasi setoran Admin.
6. **Modal Kas Awal Default Rp 0** — fitur tetap dipertahankan (opsional), tidak membebani alur buka shift.
7. **Koreksi Metode Pembayaran Mandiri Berpagar** — staff ubah `Tunai ↔ QRIS` dengan 5 pagar pengaman.
8. **Upload Foto Bukti (Object Storage Privat)** — wajib untuk QRIS, diatur per kategori untuk Pengeluaran, belum perlu untuk Setoran.
9. **Pengajuan Master (`PENDING`)** — staff mengajukan produk/cabang baru untuk disetujui Admin/Owner (`F02`).
10. **Pencatatan Setoran H+1 yang Jelas** — kolom *Tanggal Uang Diterima* (default `now`) terpisah dari *Tanggal Shift* + antrian shift belum disetor.
11. **Halaman Live *Shift Berjalan* (`/admin/shift-berjalan`)** — pantau semua gerobak aktif secara real-time.
12. **Badge Counter Antrian di Menu Persetujuan & Alokasi** — angka jumlah item `PENDING` langsung tampil di sidebar desktop & menu mobile agar Admin cepat melihat antrian yang perlu ditinjau.
13. **Pagination & Fondasi Teknis P3** — pagination detail shift (lepas batas 200 transaksi) & laporan besar, plus `pnpm test` & CI minimal.

### Out-of-Scope (Masuk Fase 2 / Fase 3 / Backlog)
- Pencatatan belanja bahan baku, resep/BOM, batch produksi dapur, & FIFO (*Fase 2*).
- Rekonsiliasi 3-arah otomatis, multi-akun kas/rekening, prive owner, & Laba Rugi bulanan PDF/Excel (*Fase 3*).
- Mode offline PWA, notifikasi WA/Telegram, payment gateway QRIS dinamis, cetak struk Bluetooth (*Backlog*).

---

## 3. Alur Pengguna & Aturan Bisnis (*Business Rules*)

### 3.1 Alokasi Stok Harian (Model 2 Pintu) & Buka Shift
- **Alur Admin (`/admin/alokasi-stok`):**
  1. Admin memilih tanggal (default hari ini WIB), mengisi `Cabang` dan/atau `Staff`, lalu mengisi daftar produk + qty yang dibagikan.
  2. **Model 2 Pintu:**
     - *Pintu 1 (Terkunci):* Admin mengisi **keduanya (`Staff + Cabang`)**. Saat staff membuka halaman *Buka Shift*, cabang & daftar stok otomatis tampil terkunci.
     - *Pintu 2 (Fleksibel):* Admin boleh mengisi **hanya `Cabang`** (belum pasti siapa yang jaga) atau **hanya `Staff`** (belum pasti cabang mana). Bagian yang kosong dilengkapi oleh staff saat buka shift.
  3. **Override Admin/Owner:** Selama alokasi masih `PENDING` (belum dibuka jadi shift), Admin/Owner dapat mengubah `Staff`, `Cabang`, atau qty item (tercatat di `audit_logs`).
- **Alur Staff (`/shift/open`):**
  1. Sistem otomatis menampilkan alokasi `PENDING` hari ini yang cocok dengan staff (atau yang terbuka di cabang pilihannya).
  2. Staff memeriksa fisik barang lalu memilih:
     - **Sesuai & Buka Shift:** alokasi berstatus `RECEIVED`, `shift_stock.opening_stock` terisi otomatis.
     - **Lapor Selisih & Buka Shift:** staff mengisi jumlah fisik yang diterima + catatan alasan. Alokasi berstatus `DISCREPANCY`. **Aturan kunci:** stok aktif di kasir **tetap mengikuti angka Admin** (mis. 50) sampai Admin menyetujui penyesuaian selisihnya!
  3. **Fallback Darurat:** Jika belum ada alokasi dari Admin, staff tetap boleh memilih *Buka Shift Manual (Darurat)*. Shift ditandai `isFallbackAllocation = true` dan memunculkan badge peringatan merah (*"Tanpa Alokasi Admin"*) di halaman Admin & laporan.
  4. **Modal Kas Awal:** Field `openingCash` bernilai default `0` dan diletakkan dalam bagian opsional agar staff tidak perlu mengisi ulang setiap hari, namun fitur tetap berfungsi penuh bila suatu saat digunakan.
- **Resolusi Selisih oleh Admin:**
  - Admin meninjau laporan selisih (`DISCREPANCY`) dan memilih **Setujui Angka Staff** (menyesuaikan `opening_stock` / `restocked_qty` — selama `sold_qty` tidak melebihi angka baru) atau **Tolak / Pertahankan Angka Admin** dengan catatan. Wajib tercatat di `audit_logs`.

### 3.2 Restock Tengah Shift (2 Arah)
- **Arah 1 — Staff Request Restock (dari `/shift/pos` atau `/shift`):**
  - Staff memilih produk & jumlah yang diminta + catatan singkat → berstatus `PENDING` dan muncul di panel *Shift Berjalan* / *Alokasi Stok* Admin.
- **Arah 2 — Admin Kirim Restock (dari `/admin/alokasi-stok` atau `/admin/shift-berjalan`):**
  - Admin bisa langsung membuat alokasi bertipe `RESTOCK` ke shift `OPEN` (baik dari request staff maupun inisiatif Admin langsung).
- **Penerimaan di Outlet:**
  - Di layar kasir/shift staff muncul banner *"Ada kiriman restock"* → staff klik **Konfirmasi Terima** atau **Lapor Selisih** (aturan sama: stok bertambah mengikuti angka Admin sampai selisih disetujui).
  - Qty restock masuk ke kolom `shift_stock.restocked_qty` (**tidak menimpa `opening_stock`**), sehingga total stok tersedia = `opening_stock + restocked_qty`.

### 3.3 Retur Sisa ke Dapur & Waste saat Tutup Shift
- Saat **Tutup Shift (`/shift/close`)**, untuk setiap produk yang masih memiliki sisa sistem (`opening + restock - sold > 0`):
  - Staff mengisi **Fisik Retur ke Dapur** (layak jual besok) dan opsional **Rusak / Waste** (default `0`, wajib catatan jika `> 0`).
  - Selisih stok dihitung dari: `(Fisik Retur + Waste) − Sisa Sistem`.
- Saat Admin memverifikasi setoran di `/admin/persetujuan/setoran`, Admin melihat rincian **Retur Layak Jual** dan **Waste** untuk dicocokkan dengan barang fisik yang kembali ke dapur.
- *(Persiapan Fase 2: Struktur retur ini nanti otomatis mengembalikan barang layak jual ke Stock Batch tertua untuk FIFO.)*

### 3.4 Koreksi Metode Pembayaran Mandiri Berpagar (*Guarded Self-Correction*)
- Staff pemilik shift `OPEN` dapat mengubah metode pembayaran transaksi `COMPLETED` (`CASH ↔ QRIS`) dengan **5 pagar wajib**:
  1. **Time Window:** Maksimal **15 menit** sejak `transactions.createdAt` (ditegakkan di server).
  2. **Arah `QRIS → CASH` (risiko rendah):** Wajib isi alasan singkat; `qrisStatus`, `qrisReference`, dan `qrisPhotoKey` dibersihkan; `totalCashSales` bertambah & `totalQrisSales` berkurang secara atomik.
  3. **Arah `CASH → QRIS` (risiko tinggi):** Wajib isi alasan + nomor referensi QRIS (dan **wajib foto bukti QRIS** bila fitur upload foto aktif); `qrisStatus` diset `PENDING` agar tetap wajib lolos rekonsiliasi mutasi Admin.
  4. **Audit & Indikator:** Tercatat di `audit_logs`, menyimpan `originalPaymentMethod`, `paymentMethodChangedAt`, `paymentMethodChangeReason`, dan menampilkan badge **`Diubah staff`** di detail transaksi & ringkasan shift.
  5. **Penanda Anomali:** Jika dalam 1 shift terdapat **> 3 transaksi** yang diubah ke `QRIS` oleh staff, sistem menampilkan peringatan anomali pada shift tersebut di halaman Admin & laporan.
- Di luar pagar (lewat 15 menit, shift sudah `CLOSED`, atau salah item/qty): tetap menggunakan jalur **Void / Koreksi Admin** (`R02`).

### 3.5 Upload Foto Bukti & Object Storage Privat
- **Kebijakan per fitur:**
  - **Transaksi QRIS:** **Wajib** upload foto bukti QRIS (termasuk saat ubah `CASH → QRIS`).
  - **Pengeluaran Shift:** Diatur melalui flag `requireReceiptPhoto` di master **Kategori Pengeluaran** (`/admin/kategori-pengeluaran`). Jika aktif → wajib upload foto struk; jika tidak → opsional.
  - **Setoran Shift:** Belum perlu foto bukti.
- **Teknis & UX Lapangan:**
  - Foto dikompres otomatis di browser (maks. lebar `1280px`, WebP/JPEG kualitas ~0.75, target `50–150 KB`) sebelum upload agar cepat di jaringan seluler.
  - Disimpan di bucket **privat** melalui abstraksi `src/lib/storage.ts` (rekomendasi awal: **Cloudflare R2** S3-compatible; fallback dev lokal: filesystem terisolasi bila env storage belum diisi).
  - Akses tampilan gambar hanya melalui endpoint terproteksi permission (`/api/files/[...key]`), bukan URL publik bebas.

### 3.6 Pengajuan Master (`PENDING`)
- Staff penjualan tidak lagi bisa langsung membuat record aktif di `products` atau `branches` lewat `POST /api/products` / `POST /api/branches`.
- Sebagai gantinya, staff mengirim **Pengajuan Master** (`PENDING`) berisi nama, kategori/alamat, dan estimasi harga (khusus produk).
- Admin/Owner meninjau di menu baru **Persetujuan › Pengajuan master** (`/admin/persetujuan/master`): dapat menyetujui (sambil melengkapi/mengoreksi harga jual & HPP resmi) atau menolak dengan alasan. Semua tercatat di `audit_logs`.

### 3.7 Pencatatan Setoran H+1 & Live *Shift Berjalan*
- **Setoran H+1 (`/admin/persetujuan/setoran`):**
  - Tambah kolom `settlementReceivedDate` (tanggal uang fisik diterima, default `now` saat Admin klik verifikasi, dapat diubah bila perlu) yang ditampilkan terpisah dari **Tanggal Shift**.
  - Sediakan tab/filter jelas: **Belum Disetor (`PENDING`)** — diurutkan dari shift terlama agar setoran menggantung H+1/H+2 langsung terlihat — vs **Sudah Diverifikasi (`VERIFIED`)**.
- **Live *Shift Berjalan* (`/admin/shift-berjalan`):**
  - Menampilkan semua shift berstatus `OPEN` saat ini: cabang, staff, jam buka, penanda *Tanpa Alokasi Admin* / *Selisih Terima* / *Request Restock*, omzet berjalan (tunai vs QRIS), jumlah item stok kritis (sisa ≤ 5 atau habis), pengeluaran pending, serta aksi cepat (*Kirim Restock*, *Detail Shift*, *Tutup Paksa*).
- **Badge Counter di Menu Persetujuan & Alokasi:**
  - Setiap menu antrian di grup **Persetujuan** (*Pengeluaran*, *Rekonsiliasi QRIS*, *Setoran shift*, *Pengajuan master*) serta *Alokasi stok* (selisih terima + request restock `PENDING`) menampilkan badge jumlah item yang menunggu aksi Admin/Owner.
  - Badge disembunyikan bila nilainya `0`, ditampilkan sebagai `99+` bila `> 99`, dan tetap terlihat rapi baik di sidebar terbuka, sidebar ciut (icon rail), maupun sheet Menu mobile.

---

## 4. Kriteria Penerimaan (*Acceptance Criteria*)

1. Admin dapat membuat alokasi stok harian (Pintu 1 & Pintu 2) dan meng-override pasangan Staff/Cabang sebelum shift dibuka.
2. Halaman Buka Shift staff otomatis terisi dari alokasi Admin; laporan selisih tetap menjaga stok kasir di angka Admin sampai disetujui; fallback manual berjalan dengan badge anomali.
3. Restock tengah shift (baik dari request staff maupun kirim langsung Admin) menambah `restocked_qty` tanpa menimpa `opening_stock` dan seluruh perhitungan sisa stok/laporan tetap konsisten.
4. Tutup shift mencatat fisik retur ke dapur + opsi waste, dan terlihat jelas saat Admin memverifikasi setoran.
5. Modal kas awal default `0` dan tidak mengganggu kecepatan buka shift, namun tetap bisa diisi opsional.
6. Staff dapat mengubah metode pembayaran dalam ≤ 15 menit saat shift `OPEN` sesuai 5 pagar pengaman; percobaan lewat 15 menit ditolak server (`409`/`403`).
7. Upload foto bukti QRIS & pengeluaran berkategori wajib-foto berjalan mulus dari HP, terkompresi, dan tidak dapat diakses tanpa sesi/permission.
8. Pengajuan produk/cabang dari staff masuk antrian `PENDING` dan baru aktif setelah disetujui Admin/Owner.
9. Verifikasi setoran menyimpan *Tanggal Uang Diterima* terpisah dari *Tanggal Shift*; halaman *Shift Berjalan* menampilkan seluruh gerobak aktif secara akurat.
10. Menu persetujuan & alokasi menampilkan badge counter item `PENDING` secara akurat di sidebar desktop dan menu mobile.
11. Detail shift mendukung pagination (tidak lagi terpotong di 200 transaksi) dan CI (`typecheck`, `lint`, `test`, `build`) berjalan otomatis.
