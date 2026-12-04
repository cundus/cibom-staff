# Daftar Pertanyaan Konfirmasi ke Client — CIBOM Staff

Tanggal dibuat: 4 Desember 2026  
Dokumen terkait: [`brainstorm.md`](brainstorm.md)

Dokumen ini berisi pertanyaan-pertanyaan yang perlu dipastikan ke client / hasil observasi lapangan untuk mematangkan desain **3 Fase Future Development** (Hardening Operasional, Produksi, dan Akuntansi).

---

## 1. Operasional Outlet & Pembagian Stok (Fase 1) — *Terkonfirmasi*

- [x] **Aturan saat terjadi selisih terima stok**
  - *Pertanyaan:* Jika admin input 50 pcs tapi staff lapor hanya terima 48 pcs, stok aktif di kasir langsung pakai **48** (sambil ditandai untuk dicek admin) atau tetap **50** sampai admin setujui?
  - *Jawaban:* **Tetap 50** sampai Admin menyetujui penyesuaian selisihnya (mencegah pengurangan stok sepihak).

- [x] **Pembagian stok per cabang atau per shift**
  - *Pertanyaan:* Apakah 1 cabang = 1 shift per hari, atau ada cabang yang punya 2 shift (pagi/sore) dalam sehari? Jika 2 shift, apakah pembagian stok dilakukan per shift atau 1 paket harian per cabang?
  - *Jawaban:* Mostly **1 cabang = 1 shift = 1 setoran**, namun **1 staff dirotasi ke beberapa cabang dengan interval tidak menentu**. Alokasi stok harian dirancang dengan model **2 pintu** (bisa dikunci ke `Staff + Cabang` saat distribusi, atau fleksibel/di-override oleh Admin/Owner).

- [x] **Alur restock di tengah shift**
  - *Pertanyaan:* Saat stok habis di tengah hari, apakah selalu admin yang langsung input kiriman restock, atau staff juga perlu fitur *request restock* dari HP?
  - *Jawaban:* **Keduanya disediakan** — Admin bisa langsung kirim restock, dan staff juga bisa mengajukan *request restock* dari HP.

- [x] **Sisa stok saat tutup shift**
  - *Pertanyaan:* Barang yang tidak laku hari ini diapakan? Dibawa pulang ke dapur (*retur*), disimpan di outlet untuk dijual besok (*carry-over*), atau dibuang (*waste*)?
  - *Jawaban:* **Dibawa pulang ke dapur (retur) untuk dijual besok.** Di Fase 1 dicatat sebagai stok sisa/retur (+ opsi waste bila ada yang rusak) yang diverifikasi Admin saat verifikasi setoran; di Fase 2 otomatis masuk kembali ke batch aslinya agar keluar duluan via FIFO keesokan harinya.

- [x] **Modal kas awal**
  - *Pertanyaan:* Apakah benar semua cabang Rp 0 (sehingga field modal kas awal bisa disembunyikan di halaman buka shift), atau ada cabang tertentu yang butuh opsi uang kembalian?
  - *Jawaban:* **Default Rp 0**, tetapi **fitur tetap dipertahankan** (opsional / bisa diisi bila suatu saat dibutuhkan).

- [x] **Aturan foto bukti**
  - *Pertanyaan:* Apakah foto struk pengeluaran, bukti QRIS, dan bukti setoran wajib di semua transaksi, atau hanya di atas nominal tertentu?
  - *Jawaban:* **Pengeluaran** sebagian perlu bukti sebagian tidak (bisa diatur per kategori pengeluaran); **QRIS wajib foto bukti**; **bukti setoran belum perlu**. Lokasi penyimpanan (object storage) belum ditentukan — kandidat utama: Cloudflare R2 (free tier 10 GB, 0 egress) / Vercel Blob / Supabase Storage.

- [x] **Kasus darurat jika Admin belum input alokasi stok harian**
  - *Pertanyaan:* Jika staff sudah siap buka gerobak tapi Admin belum sempat input pembagian stok hari itu, apakah buka shift **dikunci** (wajib tunggu Admin input), atau boleh fallback input manual dengan penanda merah (*"Tanpa Alokasi Admin"*)?
  - *Jawaban:* **Boleh fallback** input manual oleh staff, dengan penanda/flag anomali (*"Tanpa Alokasi Admin"*) agar langsung terlihat oleh Admin/Owner.

- [x] **Hak staff menambah produk/cabang baru (`F02`)**
  - *Pertanyaan:* Apakah tombol tambah produk & cabang di sisi staff **dimatikan total** (hanya Admin/Owner yang bisa tambah), atau tetap ada sebagai pengajuan (`PENDING`) yang menunggu persetujuan Admin?
  - *Jawaban:* **Diadakan alur pengajuan (`PENDING`)** yang menunggu persetujuan Admin/Owner.

- [x] **Aturan koreksi metode pembayaran mandiri oleh staff**
  - *Pertanyaan:* Jika staff boleh ubah `Tunai ↔ QRIS` sendiri, apakah batas waktu **10–15 menit** setelah transaksi dan ambang peringatan **> 3x ubah ke QRIS per shift** sudah sesuai kondisi lapangan?
  - *Jawaban:* **Cocok / disetujui.**

- [x] **Tampilan & pencatatan setoran H+1 di existing flow**
  - *Pertanyaan:* Karena setoran dilakukan H+1, apakah di halaman verifikasi setoran perlu input **"Tanggal Uang Diterima"** yang terpisah dari **"Tanggal Shift"** (plus daftar khusus shift yang *belum disetor*)?
  - *Jawaban:* **Ya, harus ada** (default `now` saat verifikasi tidak apa-apa, tetap bisa disesuaikan bila perlu).

- [x] **Catatan kekurangan/bug lain di existing flow**
  - *Pertanyaan:* Selain pembagian stok harian oleh admin dan modal kas awal, bagian mana lagi dari aplikasi sekarang yang terasa kurang pas atau menyulitkan di lapangan?
  - *Jawaban:* Belum ada tambahan lain untuk saat ini.

---

## 2. Dapur, Belanja Bahan & Bahan Pendukung (Fase 2)

- [ ] **Struktur produksi & varian**
  - *Pertanyaan:* Apakah 1 adonan/proses di dapur menghasilkan **1 jenis produk saja**, atau 1 adonan dasar dipecah menjadi beberapa produk/ukuran/varian berbeda?
  - *Jawaban:* 

- [ ] **Pelaku & frekuensi belanja bahan baku**
  - *Pertanyaan:* Siapa yang belanja bahan baku (Owner, Admin, atau Staff Produksi) dan siapa yang nanti input ke sistem? Polanya belanja harian, mingguan, atau campuran (bahan basah harian, bahan kering mingguan)?
  - *Jawaban:* 

- [ ] **Takaran bahan & top bahan utama**
  - *Pertanyaan:* Bahan utama apa saja yang porsi biayanya paling besar (top 5–10 bahan)? Saat produksi, apakah bahan ditimbang/ditakar atau masih kira-kira?
  - *Jawaban:* 

- [ ] **Produk gagal / reject di dapur**
  - *Pertanyaan:* Apakah sering ada produk gagal saat produksi (gosong, pecah, rusak), dan apakah jumlahnya biasanya dihitung?
  - *Jawaban:* 

- [ ] **Pemisahan stok per batch & preferensi metode HPP**
  - *Pertanyaan:* Di dapur, apakah stok produk jadi dipisahkan/dilabeli per tanggal produksi (termasuk saat menerima retur sisa dari cabang), atau biasanya tercampur dalam 1 wadah/freezer? *(Menentukan apakah HPP paling pas pakai **Aktual per Batch + FIFO**, **Moving Average**, **Standar Resep/BOM**, atau **Hybrid**.)*
  - *Jawaban:* 

- [ ] **Pola bahan pendukung (minyak goreng, bumbu kering, plastik/packaging)**
  - *Pertanyaan:* Lebih sering dibeli borongan oleh pusat (bal/jerigen) lalu dibagi ke outlet, atau outlet beli eceran pakai kas shift?
  - *Jawaban:* 

- [ ] **Stock opname bahan pendukung di outlet**
  - *Pertanyaan:* Apakah outlet perlu *stock opname* mingguan untuk sisa minyak, bumbu kering, dan plastik di gerobak, atau cukup dicatat saat barang masuk/dibagikan saja?
  - *Jawaban:* 

---

## 3. Alur Uang, Setoran H+1 & Akuntansi (Fase 3)

- [ ] **Teknis setoran H+1**
  - *Pertanyaan:* Penjualan tunai hari Senin disetor hari Selasa lewat cara apa—serah tunai ke admin/owner, atau staff transfer ke rekening? Apakah 1 kali setor selalu pas 1 shift, atau kadang digabung beberapa hari / dicicil?
  - *Jawaban:* 

- [ ] **Alur dana QRIS**
  - *Pertanyaan:* Uang QRIS dari semua cabang masuk ke **1 rekening yang sama** atau terpisah per cabang? Apakah pencairannya otomatis H+1?
  - *Jawaban:* 

- [ ] **Sumber dana belanja dapur**
  - *Pertanyaan:* Belanja bahan baku dapur dibayar dari uang setoran tunai cabang, kas khusus dapur, atau transfer dari rekening bank usaha?
  - *Jawaban:* 

- [ ] **Daftar akun kas / rekening usaha (pisah dari uang pribadi)**
  - *Pertanyaan:* Berapa banyak "dompet" / akun uang usaha yang perlu dicatat terpisah di sistem (mis. Kas Tunai Utama, Kas Dapur, Rekening Bank Usaha, Rekening QRIS)?
  - *Jawaban:* 

- [ ] **Kebijakan selisih kurang (barang hilang / setoran kurang)**
  - *Pertanyaan:* Jika di rekonsiliasi 3-arah ketemu selisih kurang (mis. kirim 100, laku 70, setoran cuma cukup buat 60), apakah selisihnya cukup dicatat sebagai **kerugian usaha & laporan audit**, atau dibebankan sebagai **piutang/potongan gaji staff**?
  - *Jawaban:* 

- [ ] **Komponen biaya rutin bulanan di luar shift**
  - *Pertanyaan:* Apa saja biaya tetap yang harus masuk Laba Rugi bulanan (gaji staff/dapur, sewa lapak/dapur, listrik/air, gas, bensin/transportasi distribusi, perawatan gerobak, dll.)?
  - *Jawaban:* 
