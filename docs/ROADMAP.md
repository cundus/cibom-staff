# Roadmap CIBOM Staff

Terakhir diperbarui: 3 Desember 2026.

Dokumen ini berisi rencana pelengkapan fitur dan struktur navigasi yang dituju. Urutan fase mengikuti risiko bisnis: tutup celah kerugian dulu (lihat [`AUDIT-FRAUD.md`](AUDIT-FRAUD.md)), baru tambah kapabilitas baru.

Dokumen pelacakan terkait:

- [`TECH-FIXES.md`](TECH-FIXES.md): perbaikan teknis hasil review kode (keamanan, integritas data, bersih-bersih).
- [`LAPORAN-TRACKER.md`](LAPORAN-TRACKER.md): status per tugas untuk kelengkapan laporan (lihat bagian *Kelengkapan laporan* di bawah).

## Struktur navigasi

Semua menu didefinisikan di `src/lib/navigation.ts` (`navGroups`). Setiap item menyimpan `roles` dan flag `mobile`. Sidebar desktop dirender per grup. Bottom nav mobile menampilkan maksimal 5 slot; item yang tidak muat otomatis masuk ke sheet **Menu**. Menambah halaman cukup dengan menambah satu item ke grup yang sesuai. Item boleh punya `children` (sub-menu) yang tampil di bawah induknya di sidebar saat induk aktif, dan sebagai grup sendiri di sheet **Menu**; `carryParams` membawa filter (mis. periode laporan) saat berpindah antar sub-menu.

### Sekarang

| Role | Grup | Menu |
| --- | --- | --- |
| Staff | Ruang jualan | Beranda, Jualan, Riwayat shift |
| Admin | Pantau | Ringkasan, Laporan penjualan (sub-menu: Ikhtisar, Tren omzet, Rekap bulanan, Performa cabang, Riwayat shift, Pembayaran, Kas & setoran, Pengeluaran, Produk terjual, Stok & sisa, Kinerja staff, Transaksi) |
| Admin | Persetujuan | Pengeluaran, Rekonsiliasi QRIS, Setoran shift |
| Admin | Data master | Produk, Cabang, Staff, Kategori pengeluaran |
| Semua | Akun | Profil saya |

### Target (`*` = belum ada)

| Role | Grup | Menu |
| --- | --- | --- |
| Staff | Ruang jualan | Beranda, Jualan, Riwayat shift |
| Staff | Kinerja* | Jadwal*, Target & komisi* |
| Admin/Supervisor | Pantau | Ringkasan, Shift berjalan*, Laporan penjualan |
| Admin/Supervisor | Persetujuan | Pengeluaran, Rekonsiliasi QRIS, Setoran shift, Pengajuan master* |
| Admin | Inventori* | Stok pusat*, Distribusi*, Retur & waste* |
| Admin | Data master | Produk, Kategori*, Cabang, Staff |
| Admin | Sistem* | Audit log*, Pengaturan* |
| Semua | Akun | Profil saya |

Grup baru baru muncul di sidebar setelah halamannya benar-benar ada. Jangan tambahkan link ke halaman kosong.

## Fase 1 — Kontrol fraud dan keamanan

Sumber: [`AUDIT-FRAUD.md`](AUDIT-FRAUD.md). Ini prioritas tertinggi karena celah F01–F03 memungkinkan kerugian langsung dengan selisih kas nol.

- [x] **Harga dikunci dari master** (F02). Server mengambil `sellPrice` dari tabel `products` saat buka shift (TECH-FIXES T01). Sisa celah: staff masih bisa membuat produk baru dengan harga bebas; ditutup lewat *Pengajuan master* di Fase 2.
- [ ] **Persetujuan pengeluaran** (F01). Status `PENDING/APPROVED/REJECTED`, foto bukti, dan batas nominal. Hanya pengeluaran yang disetujui mengurangi kewajiban setor. → menu *Persetujuan › Pengeluaran*.
  - [x] Status `PENDING/APPROVED/REJECTED`, kategori terkelola, halaman *Persetujuan › Pengeluaran*, dan selisih final terhadap kewajiban setor (LAPORAN-TRACKER L11).
  - [ ] Foto bukti (L15, ditunda: butuh penyimpanan file).
  - [x] Batas nominal per kategori (wajib alasan tambahan bila terlampaui) dan penanda pengeluaran berulang / menjelang tutup shift (LAPORAN-TRACKER L16).
- [ ] **Bukti QRIS** (F03). Wajib nomor referensi atau foto bukti per transaksi QRIS, ditambah rekonsiliasi dengan mutasi rekening.
  - [x] Nomor referensi QRIS (ditandai bila kosong), antrian rekonsiliasi mutasi `PENDING/VERIFIED/DISPUTED`, ekspor CSV mutasi QRIS, dan QRIS bermasalah menambah kewajiban setor final (LAPORAN-TRACKER L12).
  - [ ] Foto bukti QRIS (L15, ditunda: butuh penyimpanan file).
- [x] **Serah-terima stok dan setoran** (F04). Hitung stok fisik saat tutup shift, input setoran, lalu verifikasi oleh admin. → menu *Persetujuan › Setoran shift* (LAPORAN-TRACKER L13).
- [x] **Nonaktif paksa dan cabut sesi** (F05, F06). Kolom `sessionVersion` di `users` yang dicek di setiap request. Admin bisa menonaktifkan staff yang masih punya shift aktif dan menutup paksa shift aktif.
  - [x] Cabut sesi: `session_version`, otomatis saat ganti password/nonaktif, dan tombol *Keluarkan dari semua perangkat* (TECH-FIXES T06).
  - [x] Nonaktif segera saat shift aktif & tutup paksa shift aktif oleh admin (`POST /api/admin/shifts/[id]/force-close`, migrasi `0016`, jejak audit `SHIFT_FORCE_CLOSE`).
- [x] **Rate limit login dan pesan error generik** (F07). TECH-FIXES T03 dan T04.
- [x] **Audit log** (F08). Tabel `audit_logs` (aktor, aksi, entitas, data sebelum/sesudah) untuk reversal (R01–R08), tutup paksa shift (F05), serta perubahan data master, akun staff, dan cabut sesi. → menu *Sistem › Audit log*.
- [x] **Idempotency key** untuk transaksi dan pengeluaran (`Idempotency-Key` header/body + partial unique index per shift, migrasi `0017`), supaya kirim ulang tidak membuat catatan ganda.

## Fase 2 — Operasional harian

- [ ] **Shift berjalan**: daftar semua shift aktif secara live untuk admin, plus tutup paksa dan catatan admin.
- [ ] **Penugasan staff ke cabang**: staff hanya bisa membuka shift di cabang yang ditugaskan.
- [ ] **Pengajuan master**: produk atau cabang baru dari staff berstatus pending sampai disetujui admin.
- [ ] **Kategori produk terkelola** (tabel sendiri, bukan teks bebas).
- [ ] **Harga per cabang** (opsional) dan riwayat perubahan harga.
- [x] **Pecah laporan jadi halaman detail.** `/admin/laporan` sekarang menumpuk semua bagian (tren omzet, performa cabang, riwayat shift, ringkasan pembayaran, rincian pengeluaran, produk teratas, transaksi terbaru) di satu halaman. Jadikan `/admin/laporan` ringkasan berisi kartu ringkas per bagian, dan setiap kartu menautkan ke halaman detail sendiri: `/admin/laporan/omzet`, `/cabang`, `/shift`, `/pembayaran`, `/pengeluaran`, `/produk`, `/transaksi`. Filter rentang tanggal dan cabang ikut terbawa lewat query string, dan ekspor CSV tersedia per halaman detail. Tabel di halaman detail memakai `DataTable` (`src/components/data-table.tsx`, sudah tersedia).
  - [x] `/admin/laporan/shift`. Di ringkasan, bagian Riwayat shift sekarang hanya menampilkan 5 shift terbaru plus tautan *Lihat semua*.
  - [x] `/omzet`, `/cabang`, `/pembayaran`, `/pengeluaran`, `/produk`, `/transaksi`. Navigasi antar-detail lewat sub-menu *Laporan penjualan* di sidebar (desktop) dan baris chip di atas halaman (mobile). Kerangka halaman, filter, dan tombol ekspor ada di `src/components/report-page.tsx`; ekspor CSV per halaman lewat `/api/admin/reports/export?type=…`.
- [ ] **Pagination** detail shift (batas 200 transaksi sekarang) dan laporan (di halaman detail laporan di atas).
- [x] **Void / koreksi transaksi** dengan alasan dan persetujuan (TASKS-REVERSAL R02–R10).

## Kelengkapan laporan

Hasil review fitur laporan (1 Desember 2026). Laporan yang ada sudah cukup untuk memantau omzet, tapi data stok, kinerja staff, dan rekonsiliasi kas sudah tersimpan di database tanpa laporan. Rincian, kriteria selesai, dan status per tugas ada di [`LAPORAN-TRACKER.md`](LAPORAN-TRACKER.md).

- [x] **Tahap 1, perbaikan laporan yang ada** (L01–L05): pengelompokan produk per ID, cabang tanpa penjualan tetap tampil, keterangan dasar tanggal, filter riwayat shift, dan perbandingan dengan periode sebelumnya.
- [x] **Tahap 2, laporan baru dari data yang sudah ada** (L06–L10): *Stok & sisa*, *Kinerja staff*, *Kas & setoran*, *Rekap bulanan*, dan pola jam ramai. Tidak perlu perubahan skema.
- [x] **Tahap 3, butuh perubahan skema** (L11–L13, L16): kategori & batas nominal pengeluaran (bersama F01), referensi & rekonsiliasi QRIS (F03), serta setoran aktual & stok fisik (F04). Sisa L15 (foto bukti) ditunda menunggu penyimpanan file.
- [x] **Optimasi** (L14): index tambahan untuk filter staff dan pengeluaran.

## Fase 3 — Inventori

- [ ] Stok pusat/gudang dan **distribusi** ke gerobak, sehingga stok awal shift berasal dari distribusi, bukan input staff.
- [ ] **Retur dan waste** (barang rusak/kedaluwarsa) dengan bukti.
- [ ] **HPP per produk** dan laporan margin kotor.

## Fase 4 — Tim

- [ ] Role **SUPERVISOR/Owner**. Ubah role check menjadi permission (`role → permissions[]`) agar menu dan endpoint mengikuti permission, bukan nama role.
- [ ] **Jadwal shift** dan **absensi** (jam masuk/keluar, opsional foto dan lokasi).
- [ ] **Target dan komisi** staff. → grup *Kinerja* di sisi staff.

## Fase 5 — Analitik dan integrasi

- [ ] Laporan laba-rugi sederhana (omzet − HPP − pengeluaran).
- [ ] Ekspor Excel/PDF, selain CSV.
- [ ] Notifikasi ke admin (WhatsApp/Telegram) untuk selisih kas, pengeluaran besar, dan shift yang lupa ditutup.
- [ ] Integrasi payment gateway QRIS untuk verifikasi otomatis.
- [ ] Mode offline PWA untuk kasir (antrian transaksi saat sinyal hilang).

## Fondasi teknis (berjalan paralel)

- [ ] Perbaikan teknis hasil review kode: P1 dan P2 selesai, P3 belum. Lihat [`TECH-FIXES.md`](TECH-FIXES.md).
- [ ] Perluas tes: alur shift, transaksi bersamaan, otorisasi per role.
- [ ] CI: typecheck, lint, dan tes di setiap push.
- [ ] Error monitoring dan backup database terjadwal.
- [x] Pisahkan query per domain (`src/queries/`) dan logic bisnis ke `src/services/`.
