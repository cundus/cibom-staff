# Rencana Multi Unit Usaha (Multi-Business Unit)

Status: **Selesai — Tahap 1 (M01–M04) & Tahap 2 (M05–M07)** — diperbarui 8 Desember 2026.

## Konteks Bisnis

Owner mengelola lebih dari satu lini usaha dengan operasional harian yang identik (alokasi stok, buka/tutup shift, POS, rekonsiliasi QRIS, pengeluaran, setoran, laporan, dan buku kas) oleh tim admin/koordinator yang sama:

- **Cimol** — 18 outlet gerobak aktif (referensi: [`ref/cabang.txt`](ref/cabang.txt)).
- **Jasuke** — 3 outlet gerobak aktif (`Verbas jasuke`, `RCM jasuke`, `Borma jasuke`).
- Terbuka untuk unit usaha baru di masa depan tanpa perlu deploy aplikasi terpisah.

Menggabungkan seluruh unit usaha dalam 1 aplikasi (`cibom-staff`) memungkinkan:
1. **Satu login & satu basis data** untuk owner, admin, dan koordinator.
2. **Isolasi katalog produk per usaha** saat alokasi stok, buka shift, dan transaksi POS (gerobak Jasuke tidak tercampur produk Cimol, dan sebaliknya).
3. **Laporan konsolidasi maupun terpisah per usaha** (omzet, margin kotor, pengeluaran, arus kas, dan laba rugi).

---

## Arsitektur Data yang Direncanakan

### 1. Tabel Master `business_units`
Kolom utama:
- `id` (UUID PK)
- `code` (text unique, mis. `CIMOL`, `JASUKE`)
- `name` (text, mis. `Cimol`, `Jasuke`)
- `is_active` (boolean, default `true`)
- `sort_order` (integer, default `0`)
- `created_by_id`, `created_at`, `updated_at`

Seed default idempoten: `CIMOL` ("Cimol") dan `JASUKE` ("Jasuke").

### 2. Relasi ke Tabel Eksisting
- **`branches.business_unit_id`** (FK → `business_units.id`, `onDelete: "restrict"`):
  - Setiap cabang/gerobak terikat tepat ke 1 unit usaha.
  - Backfill cabang lama ke `CIMOL` (kecuali gerobak Jasuke → `JASUKE`).
  - `shifts`, `transactions`, `shift_expenses`, dan `stock_allocations` **tidak perlu kolom baru** karena sudah terhubung ke `branches.id` (cukup join `branches.business_unit_id`).
- **`products.business_unit_id`** (FK → `business_units.id`, nullable atau non-null sesuai keputusan bisnis):
  - Jika `non-null`: setiap produk milik tepat 1 unit usaha.
  - Jika `nullable`: `null` berarti produk bersama lintas usaha (mis. minuman/kemasan bersama) yang muncul di semua unit usaha.
- **`finance_entries.business_unit_id`** (FK → `business_units.id`, nullable):
  - Opsional untuk transaksi buku kas umum tingkat unit usaha yang tidak terikat ke 1 cabang tertentu (mis. pembelian bahan baku khusus Jasuke). Jika `branch_id` diisi, unit usaha dapat diturunkan otomatis dari cabang tersebut.
- **`master_requests`**:
  - Payload pengajuan produk/cabang baru menyertakan `businessUnitId` agar saat disetujui langsung masuk ke unit usaha yang tepat.

---

## Pertanyaan Bisnis Sebelum Implementasi

1. **Produk bersama:** Apakah ada produk yang dijual lintas usaha (mis. minuman yang dijual di gerobak Cimol sekaligus Jasuke), atau 100% produk terpisah per unit usaha?
2. **Akses admin/koordinator:** Apakah semua admin/koordinator boleh melihat seluruh unit usaha, atau perlu pembatasan scope unit usaha per akun?
3. **Rekening / metode pembayaran:** Apakah QRIS/rekening setoran sama untuk semua unit usaha, atau perlu dipisah per unit usaha?
4. **Dapur / rumah produksi:** Apakah bahan baku & stok dapur di Fase 2 juga dipisah per unit usaha?

---

## Checklist Implementasi Bertahap

### Keputusan Bisnis yang Sudah Dikonfirmasi

1. **Produk bersama:** `products.business_unit_id` boleh `NULL` dan berarti produk bersama lintas unit usaha (mis. `Es Teh Jumbo`, `Air Mineral`). Satu cabang/shift hanya boleh memakai produk unitnya sendiri + produk bersama. Aturan ini ditegakkan di server (bukan hanya UI) agar tidak bisa dibypass lewat API.
2. **Akses admin/koordinator:** Tahap 1 belum membatasi scope unit usaha per akun. Semua Admin/Owner/Koordinator dengan izin terkait dapat melihat dan mengelola seluruh unit usaha. Pembatasan per akun dapat ditambahkan di tahap berikutnya bila dibutuhkan.
3. **Rekening / metode pembayaran:** QRIS & rekening setoran masih dipakai bersama untuk semua unit usaha. Pemisahan rekening per unit usaha belum termasuk Tahap 1.
4. **Dapur / rumah produksi:** Bahan baku dan stok dapur belum dipisah per unit usaha pada Tahap 1; keputusan ini ditunda ke Fase 2 bersama modul produksi.
5. **Cabang awal:** 18 outlet Cimol + 3 outlet Jasuke (`Verbas Jasuke`, `RCM Jasuke`, `Borma Jasuke`) mengikuti [`ref/cabang.txt`](ref/cabang.txt). Sinkronisasi idempoten tersedia lewat `pnpm db:sync-branches` (dan `db:sync-branches:prod`); cabang lama di luar daftar tidak dihapus beserta riwayat shift/transaksinya.

### Tahap 1 — Pondasi Master & Isolasi Operasional (`M01`–`M04`)
- [x] **M01 — Skema & Migrasi DB:** Buat tabel `business_units`, tambah `business_unit_id` di `branches`, `products`, dan `finance_entries`, seed `CIMOL` & `JASUKE`, serta backfill data historis.
- [x] **M02 — Master Data Unit Usaha (`/admin/unit-usaha`):** CRUD master unit usaha + audit log (`BUSINESS_UNIT_CREATE`, `BUSINESS_UNIT_UPDATE`), integrasi field Unit Usaha di form Master Cabang (`/admin/cabang`), Master Produk (`/admin/produk`), dan Pengajuan Master (`/admin/persetujuan/master`).
- [x] **M03 — Isolasi Produk di Alokasi & Shift/POS:** Filter daftar produk saat buat alokasi stok, buka shift (fallback darurat), dan restock otomatis mengikuti `branch.businessUnitId` (plus produk bersama jika `business_unit_id` nullable).
- [x] **M04 — Sinkronisasi Data Cabang Awal:** Rename & seed 21 outlet aktif dari [`ref/cabang.txt`](ref/cabang.txt) dengan pemetaan 18 cabang ke `Cimol` dan 3 cabang (`Verbas jasuke`, `RCM jasuke`, `Borma jasuke`) ke `Jasuke`.

### Tahap 2 — Filter Laporan, Dashboard & Keuangan (`M05`–`M07`)
- [x] **M05 — Filter Unit Usaha di Dashboard & Laporan:** Tambah dropdown filter `Unit Usaha` (`Semua` / `Cimol` / `Jasuke`) di `/admin`, `/admin/shift-berjalan`, dan seluruh 12 sub-halaman `/admin/laporan/*` (terbawa lewat URL params & ekspor CSV).
- [x] **M06 — Filter Unit Usaha di Persetujuan:** Tambah filter `Unit Usaha` di halaman Persetujuan (Pengeluaran, Rekonsiliasi QRIS, Setoran shift, Pengajuan master).
- [x] **M07 — Keuangan & Laba-Rugi per Unit Usaha:** Dukung `businessUnitId` di Buku Kas Umum (`/admin/keuangan/buku-kas`), Arus Kas, dan Laba Rugi Kasar sehingga owner bisa melihat laporan gabungan maupun terpisah per unit usaha.
