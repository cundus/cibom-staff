# Brainstorm Tahap Pengembangan Selanjutnya — CIBOM Staff

Terakhir diperbarui: 4 Desember 2026  
Status: Dokumen hidup (*living document*) hasil diskusi arah pengembangan bersama client sebelum dipecah menjadi spesifikasi & task list implementasi.

---

## 1. Konteks & Posisi Saat Ini

### Fondasi yang Sudah Ada di Aplikasi
- **Operasional Outlet/Cabang (POS & Shift):** Buka shift, kasir tunai/QRIS, pengeluaran shift, tutup shift (hitung stok fisik & setoran), idempotency key, dan perbaikan UX mobile (`U01–U06`).
- **Kontrol Fraud & Audit Dasar:** Harga dikunci dari master, persetujuan pengeluaran (+ kategori & batas nominal), rekonsiliasi QRIS, verifikasi setoran, force-close shift, pencabutan sesi, rate limit login, audit log append-only, dan reversal/void tanpa hard-delete (`R02–R10`).
- **Laporan & Keuangan Awal:** 12 halaman laporan penjualan + CSV, kolom HPP produk + snapshot transaksi (`E02`), Laba Rugi kasar, Buku Kas Umum, Arus Kas (`E03`), serta RBAC 5 role (`E04`) termasuk ruang `/produksi` (masih *read-only*).

### Pain Point Utama dari Client (Kondisi Lapangan Saat Ini)
1. **Masih serba tulis buku** — rawan hilang, salah hitung, dan tidak bisa dipantau cepat.
2. **Hitungan setoran H+1** — pencatatan keuangan jadi berantakan, sulit mencocokkan uang yang masuk hari ini berasal dari penjualan hari mana, dan rawan kesalahan.
3. **Banyak celah kecurangan di tiap outlet/cabang** — belum ada pembanding kuat antara barang yang dikirim dapur, yang terjual, dan uang yang disetor.
4. **Arus kas belum end-to-end** — aliran uang dari modal belanja dapur → produksi → penjualan cabang → setoran → kas akhir belum menyambung dalam satu alur.
5. **Modal (HPP) tiap barang tidak jelas** — di dapur belum ada catatan detail belanja apa saja, berapa modalnya, jadi produk apa saja, dan rasio pemakaian bahan per produk.
6. **Biaya bahan pendukung belum masuk hitungan** — penjualan belum mencakup modal penggunaan **bumbu kering, minyak goreng, dan plastik/packaging**.
7. **Uang usaha dan uang pribadi bercampur** — sulit menilai apakah bisnis benar-benar untung atau sekadar mutar uang.
8. **Laporan tidak real-time** — owner baru tahu masalah setelah akumulasi kerugian membesar.

---

## 2. Peta Besar 3 Fase Pengembangan Selanjutnya

Sesuai kesepakatan dengan client, pengembangan difokuskan pada **3 fase berurutan** yang saling mengunci:

```text
Fase 1: Hardening Operasional (Outlet/Cabang)
   ↓  (existing flow rapi & celah lapangan ditutup)
Fase 2: Produksi (Dapur, Belanja Bahan, Rasio/HPP & Distribusi ke Cabang)
   ↓  (aliran barang & modal riil tercatat dari hulu ke hilir)
Fase 3: Akuntansi & Keuangan End-to-End (Rekonsiliasi 3-Arah, Kas Terpisah & Laba Rugi Otomatis)
```

---

### FASE 1 — Hardening Operasional (Pemantapan Existing Flow)

> **Tujuan:** Memastikan alur operasional yang sudah ada (buka shift → jualan → pengeluaran → tutup shift → verifikasi admin) benar-benar solid, minim salah input, dan menutup celah kecurangan di outlet/cabang sebelum masuk ke modul dapur & akuntansi.

#### Area Fokus
1. **Pembagian Stok Harian & Restock Tengah Shift oleh Admin *(Sudah Dikonfirmasi Client — Prioritas Utama Fase 1)*:**
   - **Realita rotasi staff:** Mostly `1 cabang = 1 shift = 1 setoran`, namun **1 staff dirotasi ke beberapa cabang dengan interval tidak menentu** (tidak terikat permanen ke 1 cabang).
   - **Model Alokasi Harian "2 Pintu" (Pasangan `Staff × Cabang` + Override Admin/Owner):**
     - Admin menginput pembagian stok harian ke sistem dengan mencatat `branchId` dan/atau `staffId`:
       - *Pintu 1 (Terkunci/Presisi):* Admin langsung tentukan **Staff + Cabang** saat distribusi → saat staff buka halaman **Buka Shift**, cabang & daftar stok otomatis terisi, staff tidak perlu input stok manual lagi.
       - *Pintu 2 (Fleksibel & Override):* Jika saat distribusi belum pasti siapa yang jaga (atau di cabang mana), Admin bisa mengosongkan salah satu (`staffId` atau `branchId`) agar dilengkapi saat buka shift — dan **Admin/Owner selalu bisa meng-override** pasangan Staff/Cabang sebelum shift berjalan (tercatat di audit log).
     - Dengan cara ini, **tanggung jawab (custody) stok melekat ke Staff penerima melalui Shift**, sekaligus **lokasi penjualan melekat ke Cabang**.
   - **Lapor Selisih Terima:** Staff dapat menekan *Sesuai* atau *Lapor Selisih* (input jumlah fisik diterima + catatan) jika barang yang sampai berbeda dengan catatan admin. **Stok aktif di kasir tetap mengikuti angka Admin (mis. 50) sampai Admin menyetujui penyesuaian selisihnya.**
   - **Fallback Darurat:** Jika Admin belum sempat input alokasi stok harian saat staff hendak buka shift, staff **boleh fallback input stok manual** namun shift langsung ditandai bendera anomali (*"Tanpa Alokasi Admin"*).
   - **Restock di Tengah Shift *(sering terjadi)*:** Disediakan **keduanya** — Admin dapat langsung mengirim alokasi tambahan saat shift masih `OPEN`, dan staff dapat mengirim **Request Restock** dari HP. Saat barang sampai, staff konfirmasi terima (atau lapor selisih), lalu stok bertambah tanpa menimpa stok awal (*Stok Awal + Restock = Total Diterima*).
   - **Retur Sisa ke Dapur saat Tutup Shift:** Sisa barang tidak laku dibawa pulang ke dapur untuk dijual besok. Di Fase 1 dicatat saat tutup shift (+ opsi *waste* bila ada yang rusak) dan diverifikasi Admin bersamaan dengan setoran; di Fase 2 otomatis kembali ke batch aslinya agar keluar duluan via FIFO.
   - **Modal Kas Awal Default Rp0 (Fitur Tetap Ada):** Nilai default `0`, namun field/fitur tetap dipertahankan secara opsional jika suatu saat cabang membutuhkan uang kembalian.
   - *Catatan arsitektur:* Tabel alokasi stok (`daily_allocations` / `stock_transfers`) dirancang agar di **Fase 2 (Produksi)** tinggal disambungkan sumbernya ke **Stock Batch / FIFO** hasil produksi dapur (tanpa merombak ulang alur buka shift & restock).
2. **Audit & Perbaikan Existing Flow:**
   - Inventarisasi bug, edge case, dan penyesuaian alur tambahan dari pemakaian nyata di lapangan *(akan ditambahkan bertahap sambil berjalan Fase 1)*.
   - **Koreksi Metode Pembayaran Mandiri Berpagar (*Guarded Self-Correction*):** Staff outlet boleh mengubah metode bayar transaksi (`TUNAI ↔ QRIS`) sendiri agar tidak membebani admin untuk salah pencet normal, dengan 5 pagar pengaman:
     1. *Time window* ketat (mis. maks. 10–15 menit setelah transaksi & hanya saat shift `OPEN`).
     2. Khusus arah berisiko tinggi (`TUNAI → QRIS`), wajib isi nomor referensi (+ foto bukti QRIS nantinya) dan otomatis masuk antrian rekonsiliasi QRIS (`PENDING`).
     3. Bukan edit mentah tanpa jejak: wajib tercatat di `audit_logs` + tampil badge indikator (`Diubah staff`) pada transaksi & ringkasan shift.
     4. Penanda anomali otomatis jika frekuensi perubahan `TUNAI → QRIS` melebihi ambang wajar per shift (ikut tampil di *Matriks Staff × Cabang*).
     5. Lewat batas waktu / setelah tutup shift / salah item-qty tetap lewat koreksi/void Admin/Owner.
   - Memastikan alur **setoran H+1** nyaman di existing flow: bedakan jelas antara *tanggal shift/penjualan* dengan *tanggal serah-terima uang setoran* agar tidak membingungkan saat rekonsiliasi.
3. **Menutup Celah Kontrol Outlet yang Tersisa:**
   - **Upload Foto Bukti (`L15` / `F01` / `F03`):**
     - **QRIS:** wajib foto bukti.
     - **Pengeluaran:** sebagian perlu bukti, sebagian tidak → diatur lewat flag `requireReceiptPhoto` per kategori pengeluaran.
     - **Setoran:** belum perlu foto bukti.
     - *Penyimpanan:* belum dipilih (kandidat utama: Cloudflare R2 / Vercel Blob / Supabase Storage, dibungkus abstraksi `src/lib/storage.ts` + kompresi otomatis di browser).
   - **Pengajuan Master (`F02`):** tutup celah staff membuat produk/cabang bebas; ubah menjadi alur **Pengajuan Master (`PENDING`)** yang menunggu persetujuan Admin/Owner.
   - **Halaman Live *Shift Berjalan* (`/admin/shift-berjalan`):** admin/owner bisa pantau real-time cabang mana saja yang sedang buka, omzet berjalan, stok kritis, dan pengeluaran pending.
   - *(Catatan: Penugasan permanen "1 staff = 1 cabang" tidak dipakai karena staff dirotasi dengan interval tidak menentu; kontrolnya digantikan oleh **Alokasi Stok Harian 2 Pintu + Override Admin/Owner** di poin 1.)*
4. **Skalabilitas & Kualitas Teknis:**
   - Pagination di detail shift (mengganti limit 200 transaksi) dan halaman laporan besar.
   - Rapikan sisa `TECH-FIXES.md` P3 penting: script `pnpm test`, CI (`typecheck`, `lint`, `test`, `build`), dan verifikasi keamanan produksi (`T05`).

---

### FASE 2 — Produksi (Dapur, Bahan Baku, Rasio/HPP & Distribusi)

> **Tujuan:** Mendigitalkan alur dapur yang paling rumit di bisnis F&B — dari belanja bahan baku, pemakaian bahan (termasuk bumbu kering, minyak, dan packaging), hasil produksi harian, hingga distribusi ke masing-masing cabang — sehingga **modal per produk jelas** dan **tidak ada barang hilang antara dapur dan cabang**.

#### Alur Bisnis yang Dibangun
```text
Belanja Bahan Baku (modal & harga beli riil)
   → Stok Bahan Baku & Pendukung (bahan utama, bumbu kering, minyak, plastik/packaging)
   → Master Resep / Rasio Bahan per Produk (BOM)
   → Catat Produksi Harian (Batch: bahan terpakai → jumlah produk jadi + gagal/reject)
   → Stok Pusat / Dapur (+ kalkulasi HPP riil per batch/unit)
   → Distribusi / Pengiriman ke Cabang (Surat Jalan)
   → Serah-Terima di Cabang (otomatis mengisi stok awal shift staff!)
```

#### Modul Utama di Fase 2
1. **Master Bahan Baku & Bahan Pendukung:**
   - Katalog bahan dengan satuan beli & satuan pakai (mis. beli per `kg` / `jerigen` / `pack`, pakai per `gram` / `ml` / `pcs`).
   - Klasifikasi komponen biaya agar tidak ada yang terlewat:
     - **Bahan Utama** (tepung, daging/isian, adonan dasar, dll.).
     - **Bahan Pendukung / Habis Pakai** (bumbu kering, minyak goreng, gas, dll.).
     - **Kemasan / Packaging** (plastik, box, tusuk, stiker, dll.).
2. **Pencatatan Belanja Bahan Baku (Purchase / Stock-In):**
   - Catat tanggal belanja, supplier/toko (opsional), daftar item yang dibeli, qty, total harga, metode bayar, dan foto nota.
   - Otomatis memperbarui **stok bahan baku** dan **harga pokok rata-rata (Moving Average Cost)** atau harga beli terakhir per satuan.
   - Otomatis tercatat sebagai arus kas keluar (siap terhubung ke Fase 3 Akuntansi).
3. **Resep / Rasio Bahan per Produk (BOM — Bill of Materials):**
   - Mendefinisikan komposisi bahan untuk menghasilkan 1 unit atau 1 batch produk (mis. 1 batch = 50 pcs pakai X gram bahan A, Y gram bumbu, Z ml minyak, 50 pcs plastik).
   - **Penanganan Bahan Pendukung di Outlet (Bumbu Kering, Minyak, Packaging — *Pendekatan Data-Driven / Bottom-Up*):**
     - *Realita lapangan:* dipakai di outlet, owner belum bisa mengestimasi pemakaian per porsi/hari, dan barang masuk dari **2 jalur** (dikirim bersama distribusi produk ATAU dibeli langsung oleh staff pakai kas shift).
     - *Solusi praktis (tanpa memaksa owner menebak di awal):*
       1. **Tahap Rekam Arus Masuk Aktual:** Setiap minyak/bumbu/plastik yang dikirim via distribusi **dan** setiap pembelian lewat kas shift (pakai kategori pengeluaran terstruktur: *Minyak Goreng*, *Bumbu Kering*, *Plastik/Packaging*) dicatat nilainya per cabang.
       2. **Hitung Rata-Rata Aktual Otomatis:** Setelah 2–4 minggu data terkumpul, sistem menghitung otomatis: `Total Biaya Consumables Cabang ÷ Total Pcs Terjual` → menghasilkan **biaya consumables riil per pcs** sebagai angka HPP pendukung yang objektif sekaligus benchmark antar cabang (kalau Cabang A Rp 450/pcs dan Cabang B Rp 850/pcs, langsung kelihatan indikasi pemborosan/kebocoran).
   - Menghasilkan **Estimasi HPP Otomatis per Produk** (rincian: Bahan Utama Dapur + Rata-Rata Biaya Bumbu/Minyak/Packaging Outlet) untuk memperbarui `products.hpp` dan `shift_stock.unit_hpp` secara akurat.
4. **Pencatatan Produksi Harian, Stock Batch & FIFO (`/produksi` untuk `STAFF_PRODUKSI`):**
   - Input batch produksi: pilih produk, tanggal produksi, jumlah jadi (*good*), jumlah rusak/gagal (*reject/waste*), masa simpan/kedaluwarsa (opsional), serta verifikasi bahan yang terpakai.
   - Setiap produksi membentuk **Stock Batch Produk Jadi** tersendiri di Dapur/Pusat (menyimpan `qtyRemaining`, `unitHpp` aktual batch, dan tanggal produksi).
   - **Alokasi & Distribusi Berbasis FIFO:** Saat stok dibagikan ke outlet, sistem otomatis mengambil dari **batch produksi paling lama dulu (FIFO)** sehingga umur kesegaran produk F&B terjaga dan `unit_hpp` yang terbawa ke `shift_stock` outlet akurat per batch.
   - **Metode Costing Bahan Baku (FIFO Batch vs Moving Average):**
     - *FIFO Batch Bahan Baku:* tiap belanja bahan membentuk lot sendiri (termasuk tanggal beli & harga beli) lalu dipotong otomatis dari lot tertua saat produksi — paling presisi bila harga bahan sering fluktuatif atau butuh lacak kadaluwarsa bahan.
     - *Moving Average Cost (alternatif lebih ringan):* nilai stok bahan dihitung rata-rata bergerak, sedangkan FIFO Batch fokus diterapkan di produk jadi. *(Keputusan final dikonfirmasi saat mulai desain detail Fase 2.)*
   - **HPP aktual batch** = total nilai bahan terpakai ÷ jumlah produk jadi layak jual (sehingga barang gagal/reject otomatis menaikkan biaya per unit yang sebenarnya).
   - **Opsi Metode Costing Produk Jadi (Dikonfirmasi setelah Observasi Dapur):**
     - *Opsi 1 — HPP Aktual per Batch + FIFO (rencana awal):* paling akurat terhadap fluktuasi harga & reject per batch, cocok jika stok fisik di dapur benar-benar dipisahkan/dilabeli per tanggal produksi.
     - *Opsi 2 — Moving Average Cost:* setiap produksi baru merata-ratakan HPP stok yang ada; fluktuasi harga & reject tetap tercermin, namun jauh lebih simpel saat distribusi campuran atau retur sisa dari cabang.
     - *Opsi 3 — HPP Standar Resep (BOM):* paling ringan di operasional; HPP mengikuti resep × harga bahan, sementara reject & selisih pemakaian dicatat terpisah sebagai varians/waste.
     - *Opsi Hybrid:* stok fisik & umur/FIFO tetap dilacak per batch, tetapi kalkulasi HPP (termasuk saat retur dari cabang) menggunakan *Moving Average* atau rata-rata tertimbang saat masuk ke `shift_stock`.
5. **Distribusi Dapur → Cabang & Serah-Terima Stok:**
   - Dapur/Admin mencatat pengiriman stok ke tiap cabang (produk jadi, dan bila relevan: bahan pendukung seperti minyak, bumbu kering, plastik ke gerobak).
   - Status pengiriman: `DIKIRIM` → `DITERIMA` (dikonfirmasi oleh staff cabang saat buka shift atau terima barang) / `SELISIH` (jika barang diterima tidak sesuai kiriman).
   - **Integrasi ke Buka Shift:** stok awal shift di cabang otomatis berasal dari distribusi + sisa layak jual shift sebelumnya (bukan lagi input bebas dari staff → menutup celah `F04`).
6. **Retur, Sisa & Waste:**
   - Membedakan stok sisa tutup shift menjadi: **Sisa Layak Jual** (dibawa ke shift berikutnya / retur ke dapur) vs **Waste / Rusak / Basi** (dicatat sebagai kerugian dengan alasan/foto).

---

### FASE 3 — Akuntansi & Keuangan End-to-End

> **Tujuan:** Menjadi pusat kontrol utama bagi Owner — mencocokkan otomatis seluruh angka dari **Dapur ↔ Cabang ↔ Kas**, merapikan setoran H+1, memisahkan uang usaha vs uang pribadi, dan menyajikan laporan Laba Rugi & Arus Kas bulanan secara real-time tanpa hitung manual.

#### Modul Utama di Fase 3
1. **Rekonsiliasi 3-Arah Otomatis (Dapur ↔ Cabang ↔ Kas) — *Fitur Bintang*:**
   - Satu layar/laporan per hari & per cabang yang otomatis membandingkan:
     1. **Barang Keluar Dapur (Distribusi):** misal kirim 100 pcs.
     2. **Posisi di Cabang (POS + Stok Fisik):** terjual 70 pcs, sisa layak 25 pcs, waste 5 pcs (atau selisih barang hilang jika fisik tidak klop).
     3. **Uang yang Masuk Kas (Setoran + QRIS + Pengeluaran Approved):** omzet 70 pcs seharusnya Rp X, dikurangi pengeluaran sah, dibandingkan dengan uang tunai & QRIS yang benar-benar diterima di kas.
   - **Deteksi Anomali Otomatis:** Jika kirim 100, laku 70, tapi setoran cuma cukup buat 60 → sistem langsung menandai **merah / selisih** lengkap dengan nilai rupiah & nama cabang/staff, sehingga owner bisa bertindak cepat sebelum kerugian membesar.
2. **Manajemen Setoran H+1 & Piutang Setoran (Cash in Transit):**
   - Memisahkan tegas **Tanggal Penjualan (Shift Date)** vs **Tanggal Terima Uang (Settlement Date)**.
   - Daftar **Setoran Menggantung (Belum Lunas):** uang hasil jualan kemarin yang masih dipegang staff/cabang atau QRIS yang belum cair ke rekening.
   - Mendukung pelunasan penuh maupun cicilan/parsial serta penanda jika ada kekurangan setoran (menjadi catatan piutang/tanggungan staff bila disepakati).
3. **Pemisahan Uang Usaha vs Uang Pribadi (Multi-Akun Kas & Prive):**
   - **Dompet / Akun Kas Terpisah:** mis. *Kas Tunai Usaha*, *Rekening Bank Usaha*, *Rekening Settlement QRIS*, *Kas Kecil Dapur*. Setiap uang masuk/keluar wajib jelas masuk/keluar dari akun mana.
   - **Transaksi Non-Operasional (Ekuitas):**
     - **Prive / Penarikan Owner:** uang usaha yang diambil untuk keperluan pribadi tetap tercatat mengurangi saldo kas, **tetapi TIDAK masuk sebagai biaya operasional** sehingga Laba Rugi usaha tetap murni.
     - **Suntikan Modal Owner:** tercatat menambah kas & modal, **bukan sebagai omzet penjualan**.
   - **Transfer Antar Akun:** mis. tarik tunai dari bank ke kas dapur, atau setor tunai ke bank — tidak terhitung ganda sebagai pemasukan/pengeluaran.
4. **Arus Kas End-to-End (Real-Time):**
   - Menghubungkan semua sumber secara otomatis dalam satu buku kas terpadu:
     - *Masuk:* Setoran tunai cabang (verified), pencairan QRIS (verified), pemasukan lain, suntikan modal.
     - *Keluar:* Belanja bahan baku dapur, pengeluaran operasional shift cabang (approved), biaya operasional umum (sewa, gaji, listrik, dll.), prive owner.
   - Saldo per akun kas/bank selalu ter-update real-time.
5. **Laporan Laba Rugi Bulanan & Per Cabang Otomatis:**
   - Dihitung otomatis dari data riil (tanpa input ulang manual):
     - **Omzet Penjualan Bersih**
     - **(-) HPP Riil** (sudah mencakup bahan utama + bumbu kering + minyak + packaging)
     - **(-) Nilai Waste / Barang Hilang** (dapur & cabang)
     - **= Laba Kotor**
     - **(-) Biaya Operasional Cabang** (pengeluaran shift approved)
     - **(-) Biaya Operasional Pusat / Umum** (gaji, sewa, listrik, dll.)
     - **= Laba Bersih Usaha**
   - Tampilan perbandingan antar bulan (MoM) & kontribusi profit per cabang.
   - Ekspor laporan rapi (PDF / Excel `.xlsx` selain CSV) siap baca untuk owner.
6. **Matriks Analitik `Staff × Cabang` (Pemisah Masalah Oknum vs Masalah Lokasi):**
   - Karena staff dirotasi antar cabang, setiap metrik penting (rata-rata omzet/shift, % selisih setoran, % selisih stok/waste, dan biaya consumables/pcs) dapat dilihat dalam **tabel silang (cross-tab) Staff × Cabang**:
     - Jika **Staff A** selalu bermasalah/selisih di Cabang 1, 2, dan 3 → indikasi kuat **masalah integritas/performa di Staff A**.
     - Jika **Staff B** (dan staff lain) bagus di Cabang 1 & 3, tetapi selalu lesu di Cabang 2 → indikasi kuat **lokasi Cabang 2 memang tidak layak dilanjutkan**.
   - Membantu Owner mengambil keputusan objektif berbasis data (tindakan HR/audit vs evaluasi/penutupan cabang).

---

## 3. Daftar Checklist Pertanyaan untuk Dikonfirmasi ke Client

Seluruh pertanyaan pendalaman untuk **Fase 1 (Operasional Outlet & Pembagian Stok)**, **Fase 2 (Dapur, Belanja Bahan & Bahan Pendukung)**, dan **Fase 3 (Alur Uang, Setoran H+1 & Akuntansi)** dipisahkan ke dokumen tersendiri agar mudah dibawa saat diskusi dengan client:

→ Lihat [`client-questions.md`](client-questions.md).

---

## 4. Backlog / Pertimbangan Setelah 3 Fase Utama

Ide-ide bagus yang bisa dipertimbangkan menyusul setelah 3 fase inti di atas berjalan stabil:
- Mode Offline PWA untuk kasir (antrian lokal saat sinyal gerobak putus).
- Notifikasi otomatis WhatsApp / Telegram (alert selisih kas/barang, rekap harian otomatis).
- Integrasi QRIS dinamis / Payment Gateway (verifikasi pembayaran otomatis lewat webhook).
- Cetak struk Bluetooth thermal 58mm / kirim struk via WhatsApp.
- Jadwal shift, absensi (foto/GPS), target penjualan & komisi staff.
- Promo, diskon, dan paket bundling.

---

## 5. Catatan Diskusi Tambahan

*(Ruang untuk mencatat hasil jawaban client dan keputusan desain berikutnya.)*

- **4 Des 2026:** Disepakati kerangka 3 fase utama bersama client: (1) Hardening Operasional, (2) Produksi (detail belanja bahan, rasio/HPP termasuk bumbu kering, minyak, plastik/packaging, & distribusi ke cabang), dan (3) Akuntansi End-to-End (rekonsiliasi 3-arah dapur–cabang–kas, rapikan setoran H+1, pisah uang usaha vs pribadi, dan laba rugi bulanan otomatis).
- **4 Des 2026 (Lanjutan):**
  - Minyak goreng, bumbu kering, dan plastik/packaging terkonfirmasi **dipakai di outlet**, owner belum bisa estimasi pemakaian per porsi/hari, dan masuk dari 2 jalur (distribusi atau beli pakai kas shift) → disepakati pendekatan **data-driven / bottom-up** (rekam arus masuk aktual dulu dari distribusi + pengeluaran shift terkategori, lalu sistem hitung rata-rata biaya consumables per pcs secara otomatis).
  - **Pembagian stok harian oleh Admin** masuk ke **Fase 1 (Hardening Operasional)** dengan fitur: auto-fill stok saat buka shift, **lapor selisih terima**, **restock di tengah shift** (sering terjadi), dan **tanpa modal kas awal** (default `0`).
  - Detail pola produksi dapur (batch/varian & aturan sisa barang) di-*keep* dulu menunggu observasi lapangan.
- **4 Des 2026 (Rotasi Staff & Matriks Staff × Cabang):**
  - Terkonfirmasi: mostly `1 cabang = 1 shift = 1 setoran`, dan **1 staff dirotasi antar cabang dengan interval tidak menentu**.
  - Alokasi stok harian dirancang dengan **2 pintu + override Admin/Owner** (bisa kunci `Staff + Cabang`, atau fleksibel isi salah satu dulu lalu dilengkapi saat buka shift). Tanggung jawab (custody) stok melekat ke Staff melalui Shift yang membawa pasangan `(staffId, branchId)`.
  - Ditambahkan kebutuhan **Matriks Analitik `Staff × Cabang`** untuk memisahkan secara objektif antara *indikasi kecurangan/underperform oknum staff* vs *cabang yang memang tidak layak dilanjutkan*.
- **4 Des 2026 (Koreksi Metode Pembayaran):**
  - Disepakati opsi **Self-Correction Berpagar oleh Staff Outlet** (bukan edit mentah bebas, dan tidak semua membebani admin): dibatasi *time window* 10–15 menit saat shift `OPEN`, arah `TUNAI → QRIS` wajib referensi/bukti & masuk rekonsiliasi QRIS, tercatat penuh di `audit_logs` + badge indikator, serta diberi penanda anomali jika terlalu sering.
- **4 Des 2026 (Metode HPP Produk Jadi di Fase 2):**
  - Dicatat bahwa pendekatan **HPP Aktual per Batch + FIFO** membuat HPP antar batch bisa berbeda (dipengaruhi fluktuasi harga bahan, jumlah reject/gagal, dan selisih pemakaian bahan). Disiapkan alternatif **Moving Average**, **HPP Standar (BOM)**, dan **Hybrid** (lacak FIFO/umur fisik per batch, namun HPP & retur pakai Moving Average) untuk diputuskan setelah observasi lapangan dapur.
