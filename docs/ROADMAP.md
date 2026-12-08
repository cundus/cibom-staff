# Roadmap CIBOM Staff

Terakhir diperbarui: 8 Desember 2026.

Dokumen ini berisi rencana pelengkapan fitur dan struktur navigasi yang dituju. Urutan fase mengikuti risiko bisnis: tutup celah kerugian dulu (lihat [`AUDIT-FRAUD.md`](AUDIT-FRAUD.md)), perkuat operasional harian, lalu bangun modul produksi dapur dan akuntansi end-to-end.

Dokumen pelacakan terkait:

- [`TASKS-FASE1-HARDENING.md`](TASKS-FASE1-HARDENING.md): checklist implementasi Fase 1 Hardening Operasional (`H01`–`H11`, selesai 100%).
- [`TASKS-AUTOMATION-CRON.md`](TASKS-AUTOMATION-CRON.md): rencana otomasi serverless tanpa VPS (*auto-close shift* & *auto-delete* foto bukti kedaluwarsa, `A01`–`A05`).
- [`TASKS-MULTI-BUSINESS-UNIT.md`](TASKS-MULTI-BUSINESS-UNIT.md): rencana dukungan multi unit usaha (mis. Cimol & Jasuke dalam 1 app, `M01`–`M07`).
- [`TASKS-FASE2-PRODUKSI.md`](TASKS-FASE2-PRODUKSI.md): checklist implementasi Fase 2 Produksi & Inventori Dapur (`P01`–`P07`, selesai 100%).
- [`future/PRD-FASE1-HARDENING.md`](future/PRD-FASE1-HARDENING.md) & [`future/brainstorm.md`](future/brainstorm.md): spesifikasi bisnis pasca-diskusi client (Fase 1 Hardening, Fase 2 Produksi, Fase 3 Akuntansi).
- [`TECH-FIXES.md`](TECH-FIXES.md): perbaikan teknis hasil review kode (keamanan, integritas data, bersih-bersih).
- [`LAPORAN-TRACKER.md`](LAPORAN-TRACKER.md): status per tugas untuk kelengkapan laporan.

## Struktur navigasi

Semua menu didefinisikan di `src/lib/navigation.ts` (`navGroups`). Setiap item memakai `permission` / `permissions` (RBAC berbasis permission dari database dengan 5 role: `STAFF_PENJUALAN`, `STAFF_PRODUKSI`, `ADMIN`, `OWNER`, `DEVELOPER`) dan flag `mobile`. Sidebar desktop dirender per grup, dilengkapi badge counter antrian untuk item persetujuan & alokasi (`H10`). Bottom nav mobile menampilkan maksimal 5 slot; item yang tidak muat otomatis masuk ke sheet **Menu**. Item boleh punya `children` (sub-menu) dan `carryParams` untuk membawa filter antar sub-menu.

### Sekarang

| Role / Akses | Grup | Menu |
| --- | --- | --- |
| Staff Penjualan (`shift:operate`) | Ruang jualan | Beranda, Jualan, Riwayat shift |
| Staff Produksi (`production:view`, `inventory:view`) | Produksi | Ruang produksi, Bahan baku, Belanja bahan, Resep & HPP, Kartu stok |
| Admin / Owner (`reports:view` / `finance:view`) | Produksi | Biaya consumables (benchmark per pcs per cabang) |
| Admin / Owner (`admin:dashboard`, `reports:view`, `finance:view`, `approvals:manage`) | Pantau | Ringkasan, Shift berjalan, Alokasi stok, Laporan penjualan (12 sub-menu: Ikhtisar, Tren omzet, Rekap bulanan, Performa cabang, Riwayat shift, Pembayaran, Kas & setoran, Pengeluaran, Produk terjual, Stok & sisa, Kinerja staff, Transaksi), Keuangan (Laba rugi kasar, Buku kas umum, Arus kas) |
| Admin / Owner (`approvals:manage`) | Persetujuan | Pengeluaran, Rekonsiliasi QRIS, Setoran shift, Pengajuan master |
| Admin / Owner (`master:manage`, `users:manage_staff`) | Data master | Produk, Cabang, Staff, Kategori pengeluaran |
| Owner / Developer (`roles:manage`, `audit:view`) | Sistem | Hak akses & role, Audit log |
| Semua | Akun | Profil saya |

### Target lanjutan (`*` = belum ada)

| Role / Akses | Grup | Menu |
| --- | --- | --- |
| Staff Penjualan | Kinerja* | Jadwal*, Target & komisi* |
| Admin / Owner | Keuangan lanjutan* | Rekonsiliasi 3-arah*, Akun bisnis vs pribadi (Prive/Modal)*, Laba-rugi bulanan otomatis*, Matriks Staff × Cabang* |
| Admin / Owner | Sistem | Hak akses & role, Audit log, Pengaturan* |

Grup baru baru muncul di sidebar setelah halamannya benar-benar ada. Jangan tambahkan link ke halaman kosong.

## Fase 1 — Kontrol fraud, keamanan & hardening operasional (Selesai)

Sumber: [`AUDIT-FRAUD.md`](AUDIT-FRAUD.md) & [`TASKS-FASE1-HARDENING.md`](TASKS-FASE1-HARDENING.md).

- [x] **Harga dikunci dari master** (F02). Server mengambil `sellPrice` & `hpp` dari tabel `products` saat buka shift / alokasi (T01). Celah pembuatan produk/cabang bebas oleh staff sudah ditutup (`403` tanpa `master:manage`) dan diganti alur *Pengajuan master* (`H08`).
- [x] **Persetujuan pengeluaran** (F01). Status `PENDING/APPROVED/REJECTED`, kategori terkelola, batas nominal per kategori + penanda anomali (L11, L16), serta **foto bukti struk per kategori** (`H01`, `H02`). → menu *Persetujuan › Pengeluaran*.
- [x] **Bukti QRIS & rekonsiliasi** (F03). Nomor referensi QRIS, antrian rekonsiliasi mutasi `PENDING/VERIFIED/DISPUTED`, ekspor CSV (L12), serta **foto bukti QRIS wajib** dengan lightbox zoom (`H01`, `H02`). → menu *Persetujuan › Rekonsiliasi QRIS*.
- [x] **Alokasi stok harian 2 pintu, restock tengah shift & retur/waste** (`H03`, `H04`, `H05`). Alokasi dari admin (Pintu 1 & Pintu 2), laporan selisih terima (tetap pakai angka admin sampai di-resolve), fallback darurat ber-badge anomali, modal kas default `0`, restock 2 arah, serta retur fisik & waste saat tutup shift. → menu *Pantau › Alokasi stok*.
- [x] **Koreksi metode bayar mandiri berpagar** (`H06`). Staff dapat mengubah `CASH ↔ QRIS` dalam jendela 15 menit saat shift `OPEN` (wajib alasan & foto jika ke QRIS) dengan row lock, audit log, dan flag anomali `> 3x`.
- [x] **Serah-terima stok & setoran H+1** (F04, `H07`). Hitung stok fisik & waste saat tutup shift, input setoran, verifikasi admin dengan *Tanggal Uang Diterima*, badge `H+1`/`H+2`, dan antrian `PENDING` dari shift terlama. → menu *Persetujuan › Setoran shift*.
- [x] **Nonaktif paksa dan cabut sesi** (F05, F06). `session_version` di `users`, cabut semua sesi (T06), serta nonaktif staff & tutup paksa shift aktif (`POST /api/admin/shifts/[id]/force-close`, audit `SHIFT_FORCE_CLOSE`).
- [x] **Rate limit login dan pesan error generik** (F07, T03–T04).
- [x] **Audit log** (F08). Tabel `audit_logs` dalam `db.transaction` untuk reversal, tutup paksa, alokasi/override/resolve, koreksi metode bayar, pengajuan master, perubahan master/staff/role, dan cabut sesi. → menu *Sistem › Audit log*.
- [x] **Idempotency key** untuk transaksi dan pengeluaran (`Idempotency-Key` + partial unique index per shift).
- [x] **Kontrol live & antrian** (`H08`–`H10`): halaman live *Shift berjalan* (`/admin/shift-berjalan`), *Pengajuan master* (`/admin/persetujuan/master`), dan badge counter antrian di `AppShell`.

## Operasional harian & laporan

- [x] **Pecah laporan jadi halaman detail** (`/admin/laporan` + 12 sub-halaman detail dengan filter terbawa & ekspor CSV).
- [x] **Pagination** detail shift (`/shifts/[id]`, hapus batas 200 transaksi) & halaman laporan (`H11`).
- [x] **Void / koreksi transaksi** dengan alasan dan persetujuan (`TASKS-REVERSAL` R02–R10).
- [x] **Kelengkapan laporan** (`LAPORAN-TRACKER.md` L01–L16, termasuk L15 foto bukti di `H01`–`H02`).
- [x] **Dukungan multi unit usaha** (`M01`–`M07`): Cimol, Jasuke, dan unit baru dalam 1 aplikasi — master unit usaha & relasi cabang/produk, isolasi produk di alokasi/shift/POS, filter Unit Usaha di dashboard, laporan, persetujuan, serta Laba Rugi Kasar, Arus Kas, dan Buku Kas Umum. Lihat [`TASKS-MULTI-BUSINESS-UNIT.md`](TASKS-MULTI-BUSINESS-UNIT.md).
- [ ] **Penugasan staff ke cabang** (opsional: batasi staff hanya bisa membuka shift di cabang tertentu selain via alokasi).
- [ ] **Kategori produk terkelola** (tabel sendiri, bukan teks bebas).
- [ ] **Harga per cabang** (opsional) dan riwayat perubahan harga.

## Fase 2 — Produksi & Inventori Dapur (Selesai)

Acuan: [`TASKS-FASE2-PRODUKSI.md`](TASKS-FASE2-PRODUKSI.md), [`future/brainstorm.md`](future/brainstorm.md) & [`future/client-questions.md`](future/client-questions.md) §2. Seluruh task `P01`–`P07` selesai 100%.

- [x] **Distribusi stok ke cabang & retur/waste** (fondasi 2 pintu, restock tengah shift, retur & waste tutup shift selesai di `H03`–`H05`; `stock_allocation_items.production_batch_id` menyimpan jejak FIFO).
- [x] **HPP per produk & laporan margin kotor dasar** (`/admin/keuangan`).
- [x] **Stok bahan baku & pembelian dapur** (`P01`–`P03`): master bahan (`/admin/produksi/bahan-baku`), belanja multi-item dengan konversi satuan & Moving Average Cost (`/admin/produksi/pembelian`), kartu stok (`/admin/produksi/kartu-stok`).
- [x] **Resep / BOM & rasio produksi** (`P04`): komposisi bahan per batch, estimasi HPP batch & per unit, sinkron ke HPP produk (`/admin/produksi/resep`).
- [x] **Batch produksi & Stock Batch / FIFO** (`P05`–`P06`): pencatatan produksi harian di `/produksi`, pemotongan stok dapur FIFO saat alokasi cabang, dan retur sisa layak jual ke dapur.
- [x] **Laporan biaya consumables per pcs per cabang** (`P07`): benchmark data-driven dari belanja pusat + pengeluaran shift terkategori, penanda cabang > 130% rata-rata (`/admin/produksi/consumables`).

## Fase 3 (Roadmap Baru) — Akuntansi End-to-End & Analitik

Acuan: [`future/brainstorm.md`](future/brainstorm.md) & [`future/client-questions.md`](future/client-questions.md) §3 (menunggu konfirmasi detail keuangan dari client).

- [x] **Fondasi keuangan dasar**: Laba rugi kasar, Buku kas umum, dan Arus kas (`/admin/keuangan/*`).
- [ ] **Rekonsiliasi 3-arah** (Dapur ↔ Cabang ↔ Kas).
- [ ] **Pemisahan rekening bisnis vs pribadi** (pencatatan Prive / Setoran Modal).
- [ ] **Laporan laba-rugi bulanan otomatis** (omzet − HPP FIFO − operasional dapur & cabang).
- [ ] **Matriks analitik `Staff × Cabang`** & ekspor Excel/PDF.
- [ ] **Notifikasi otomatis** (WhatsApp/Telegram) untuk anomali kas, selisih terima, dan shift lupa ditutup.

## Tim & RBAC

- [x] **RBAC berbasis permission (`role → permissions[]`) & 5 role** (`STAFF_PENJUALAN`, `STAFF_PRODUKSI`, `ADMIN`, `OWNER`, `DEVELOPER`) + halaman kelola hak akses `/admin/role` (E04).
- [ ] **Jadwal shift** dan **absensi** (jam masuk/keluar, opsional foto dan lokasi).
- [ ] **Target dan komisi** staff. → grup *Kinerja* di sisi staff.

## Fondasi teknis (berjalan paralel)

- [x] Pisahkan query per domain (`src/queries/`) dan logic bisnis ke `src/services/`.
- [x] Perbaikan teknis hasil review kode: P1, P2, dan P3 (`T24`–`T26` di `H11`). Lihat [`TECH-FIXES.md`](TECH-FIXES.md).
- [x] Test runner deterministik (`pnpm test` untuk unit test tanpa DB; `pnpm test:integration` untuk suite integrasi lengkap di `tests/`).
- [x] CI otomatis (`.github/workflows/ci.yml`: `typecheck`, `lint`, `test`, `build`).
- [ ] Otomasi serverless: *auto-close shift* terbengkalai & *auto-delete* foto bukti kedaluwarsa (`A01`–`A05`, lihat [`TASKS-AUTOMATION-CRON.md`](TASKS-AUTOMATION-CRON.md)).
- [ ] Error monitoring dan backup database terjadwal.
