# Roadmap CIBOM Staff

Terakhir diperbarui: 12 November 2026.

Dokumen ini berisi rencana pelengkapan fitur dan struktur navigasi yang dituju. Urutan fase mengikuti risiko bisnis: tutup celah kerugian dulu (lihat [`AUDIT-FRAUD.md`](AUDIT-FRAUD.md)), baru tambah kapabilitas baru.

## Struktur navigasi

Semua menu didefinisikan di `src/lib/navigation.ts` (`navGroups`). Setiap item menyimpan `roles` dan flag `mobile`. Sidebar desktop dirender per grup. Bottom nav mobile menampilkan maksimal 5 slot; item yang tidak muat otomatis masuk ke sheet **Menu**. Menambah halaman cukup dengan menambah satu item ke grup yang sesuai. Item boleh punya `children` (sub-menu) yang tampil di bawah induknya di sidebar saat induk aktif, dan sebagai grup sendiri di sheet **Menu**; `carryParams` membawa filter (mis. periode laporan) saat berpindah antar sub-menu.

### Sekarang

| Role | Grup | Menu |
| --- | --- | --- |
| Staff | Ruang jualan | Beranda, Jualan, Riwayat shift |
| Admin | Pantau | Ringkasan, Laporan penjualan (sub-menu: Ikhtisar, Tren omzet, Performa cabang, Riwayat shift, Pembayaran, Pengeluaran, Produk terjual, Transaksi) |
| Admin | Data master | Produk, Cabang, Staff |
| Semua | Akun | Profil saya |

### Target (`*` = belum ada)

| Role | Grup | Menu |
| --- | --- | --- |
| Staff | Ruang jualan | Beranda, Jualan, Riwayat shift |
| Staff | Kinerja* | Jadwal*, Target & komisi* |
| Admin/Supervisor | Pantau | Ringkasan, Shift berjalan*, Laporan penjualan |
| Admin/Supervisor | Persetujuan* | Pengeluaran*, Setoran*, Pengajuan master* |
| Admin | Inventori* | Stok pusat*, Distribusi*, Retur & waste* |
| Admin | Data master | Produk, Kategori*, Cabang, Staff |
| Admin | Sistem* | Audit log*, Pengaturan* |
| Semua | Akun | Profil saya |

Grup baru baru muncul di sidebar setelah halamannya benar-benar ada. Jangan tambahkan link ke halaman kosong.

## Fase 1 — Kontrol fraud dan keamanan

Sumber: [`AUDIT-FRAUD.md`](AUDIT-FRAUD.md). Ini prioritas tertinggi karena celah F01–F03 memungkinkan kerugian langsung dengan selisih kas nol.

- [ ] **Harga dikunci dari master** (F02). Server mengambil `sellPrice` dari tabel `products` saat buka shift. Perubahan harga hanya lewat admin, atau lewat pengajuan yang disetujui.
- [ ] **Persetujuan pengeluaran** (F01). Status `PENDING/APPROVED/REJECTED`, foto bukti, dan batas nominal. Hanya pengeluaran yang disetujui mengurangi kewajiban setor. → menu *Persetujuan › Pengeluaran*.
- [ ] **Bukti QRIS** (F03). Wajib nomor referensi atau foto bukti per transaksi QRIS, ditambah rekonsiliasi dengan mutasi rekening.
- [ ] **Serah-terima stok dan setoran** (F04). Hitung stok fisik saat tutup shift, input setoran, lalu verifikasi oleh admin. → menu *Persetujuan › Setoran*.
- [ ] **Nonaktif paksa dan cabut sesi** (F05, F06). Kolom `sessionVersion` di `users` yang dicek di setiap request. Admin bisa menutup paksa shift aktif.
- [ ] **Rate limit login dan pesan error generik** (F07).
- [ ] **Audit log** (F08). Tabel `audit_logs` (aktor, aksi, entitas, data sebelum/sesudah). → menu *Sistem › Audit log*.
- [ ] **Idempotency key** untuk transaksi dan pengeluaran, supaya kirim ulang tidak membuat catatan ganda.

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
- [ ] **Void / koreksi transaksi** dengan alasan dan persetujuan.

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

- [ ] Perluas tes: alur shift, transaksi bersamaan, otorisasi per role.
- [ ] CI: typecheck, lint, dan tes di setiap push.
- [ ] Error monitoring dan backup database terjadwal.
- [x] Pisahkan query per domain (`src/queries/`) dan logic bisnis ke `src/services/`.
