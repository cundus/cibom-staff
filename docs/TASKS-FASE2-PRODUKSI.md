# Task List & Implementation Plan — Fase 2: Produksi & Inventori Dapur (`P01`–`P07`)

Dibuat: 8 Desember 2026. Status: `[ ]` belum, `[~]` dikerjakan, `[x]` selesai.  
**Status akhir: seluruh Fase 2 (`P01`–`P07`) selesai 100%.**  
Acuan bisnis: [`future/brainstorm.md`](future/brainstorm.md) & [`future/client-questions.md`](future/client-questions.md) §2.

---

## Keputusan Arsitektur yang Sudah Dikonfirmasi

1. **Metode Costing & Stok Produk Jadi (Hybrid):**
   - **Stok fisik & umur produk jadi:** dilacak per **Batch Produksi (`production_batches`)** dengan alokasi keluar **FIFO** (batch tertua dipakai lebih dulu saat distribusi ke cabang).
   - **HPP produk jadi & retur cabang:** memakai **Moving Average Cost** — setiap produksi baru merata-ratakan HPP stok jadi yang ada, dan retur sisa layak jual dari cabang kembali ke stok dapur tanpa memecah histori HPP.
   - **Costing bahan baku:** memakai **Moving Average Cost** per satuan pakai (`gram` / `ml` / `pcs`) yang otomatis diperbarui setiap pencatatan belanja bahan.
2. **Struktur Produksi Dapur:**
   - **1 Batch = 1 Produk** untuk tahap awal (mudah diperluas ke multi-output di masa depan bila dibutuhkan).
   - Mencatat `qtyProduced` (layak jual) dan `qtyRejected` (gagal/rusak di dapur); biaya bahan tetap dibebankan ke produk layak jual sehingga HPP riil mencerminkan tingkat reject.
3. **Kaitan dengan Multi Unit Usaha (`Cimol` & `Jasuke`):**
   - **Fleksibel (`business_unit_id` nullable)** pada master bahan baku (`raw_materials`) dan belanja bahan — bahan bisa khusus 1 unit usaha (`CIMOL` / `JASUKE`) atau bersama lintas usaha (`null`, mis. minyak goreng, plastik, gas), konsisten dengan pola `products`.
4. **Akses RBAC (Berbasis Permission):**
   - Tambah permission baru di `src/lib/permissions.ts` (bisa diatur ulang lewat `/admin/role`):
     - `inventory:view` — lihat stok bahan baku, pembelian, resep, dan riwayat mutasi stok (default: `STAFF_PRODUKSI`, `ADMIN`, `OWNER`, `DEVELOPER`).
     - `inventory:manage` — kelola master bahan baku, catat/void belanja bahan, kelola resep/BOM (default: `ADMIN`, `OWNER`, `DEVELOPER`).
     - `production:operate` — catat/void batch produksi harian di `/produksi` (default: `STAFF_PRODUKSI`, `ADMIN`, `OWNER`, `DEVELOPER`).
5. **Integritas Data & Audit:**
   - Tidak ada hard-delete data inventori/pembelian/produksi — semua pembatalan memakai status `ACTIVE` → `VOID` (alasan min. 10 karakter) + jurnal pembalik stok + `audit_logs` dalam `db.transaction`.

---

## Ringkasan Status & Urutan Eksekusi

| ID | Wave | Task | Prioritas | Estimasi | Tergantung | Status |
| --- | :---: | --- | :---: | :---: | --- | :---: |
| P01 | 1 | Skema DB, Migrasi Fase 2 & Permission RBAC Baru | P1 | M | — | [x] |
| P02 | 1 | Master Bahan Baku & Pendukung (`/admin/produksi/bahan-baku`) | P1 | M | P01 | [x] |
| P03 | 2 | Pencatatan Belanja Bahan Baku & Moving Average Cost (`/admin/produksi/pembelian`) | P1 | L | P02 | [x] |
| P04 | 2 | Master Resep / BOM per Produk & Estimasi HPP (`/admin/produksi/resep`) | P1 | M | P02 | [x] |
| P05 | 3 | Pencatatan Produksi Harian & Stock Batch di `/produksi` | P1 | L | P03, P04 | [x] |
| P06 | 3 | Integrasi Distribusi Cabang (FIFO Batch) & Retur Tutup Shift ke Dapur | P1 | L | P05 | [x] |
| P07 | 4 | Kartu Stok Bahan Baku & Laporan Biaya Consumables per Pcs per Cabang | P2 | M | P03, P05 | [x] |

---

## Rincian Per Task

### P01 — Skema DB, Migrasi Fase 2 & Permission RBAC Baru
- **Skema (`src/db/schema.ts`):**
  - Enum baru:
    - `raw_material_category`: `["MAIN", "CONSUMABLE", "PACKAGING"]`
    - `raw_material_movement_type`: `["PURCHASE", "PURCHASE_VOID", "PRODUCTION_USE", "PRODUCTION_VOID", "ADJUSTMENT"]`
    - `purchase_status`: `["ACTIVE", "VOID"]`
    - `production_batch_status`: `["ACTIVE", "VOID"]`
  - Tabel baru:
    - `raw_materials`: `id`, `name` (unique lower), `category`, `businessUnitId` (nullable FK), `purchaseUnit` (mis. `kg`, `jerigen`, `pack`), `usageUnit` (mis. `gram`, `ml`, `pcs`), `conversionFactor` (integer > 0, mis. `1000` untuk 1 kg = 1000 gram), `stockQty` (integer >= 0 dalam satuan pakai), `minStockQty` (integer >= 0), `avgUnitCost` (integer >= 0 — biaya per satuan pakai dalam rupiah, atau presisi scaled/desimal), `isActive`, `createdById`, timestamps.
    - `raw_material_purchases` & `raw_material_purchase_items`: nota belanja bahan (tanggal, supplier opsional, `businessUnitId` nullable, `paymentMethod`, `totalAmount`, `receiptPhotoKey`, `financeEntryId` opsional untuk sinkron ke Buku Kas, status `ACTIVE`/`VOID` + void fields, item: `rawMaterialId`, `purchaseQty`, `usageQty`, `totalCost`, `unitCost`).
    - `raw_material_movements`: buku besar mutasi stok bahan (`rawMaterialId`, `type`, `qtyDelta`, `balanceAfter`, `unitCost`, `referenceType`, `referenceId`, `note`, `createdById`, `createdAt`).
    - `product_recipes` & `product_recipe_items`: 1 resep aktif per produk (`productId` unique, `batchYield` integer > 0, `notes`, items: `rawMaterialId`, `qtyRequired` dalam satuan pakai per 1 batch).
    - `production_batches` & `production_batch_materials`: catatan produksi harian (`batchCode` unique, `productId`, `productionDate`, `qtyProduced`, `qtyRejected`, `qtyRemaining` untuk FIFO, `totalMaterialCost`, `unitHpp`, `status` `ACTIVE`/`VOID`, bahan terpakai per batch).
  - Relasi tambahan:
    - `stock_allocation_items.production_batch_id` (nullable FK ke `production_batches.id`) untuk jejak FIFO distribusi ke cabang.
- **RBAC (`src/lib/permissions.ts`):**
  - Tambah `inventory:view`, `inventory:manage`, `production:operate` ke `ALL_PERMISSIONS`, `ROLE_PERMISSIONS`, dan grup UI `/admin/role`.
- **Audit (`src/services/audit.ts`):**
  - Tambah entity & action audit untuk `RAW_MATERIAL`, `RAW_MATERIAL_PURCHASE`, `PRODUCT_RECIPE`, `PRODUCTION_BATCH`.

### P02 — Master Bahan Baku & Pendukung (`/admin/produksi/bahan-baku`)
- CRUD master bahan baku (`MAIN` / `CONSUMABLE` / `PACKAGING`), satuan beli & pakai + rasio konversi, batas stok minimum (peringatan stok menipis), filter unit usaha & kategori, serta penyesuaian stok manual (*stock opname*) ber-audit log.

### P03 — Pencatatan Belanja Bahan Baku (`/admin/produksi/pembelian`)
- Form input belanja multi-item (qty dalam satuan beli otomatis dikonversi ke satuan pakai, harga total per item, foto nota opsional via `storage.ts`, metode bayar, unit usaha).
- Otomatis menambah `raw_materials.stockQty`, menghitung ulang `avgUnitCost` (Moving Average), mencatat `raw_material_movements`, dan opsi otomatis mencatat ke `finance_entries` (Buku Kas Umum).
- Mendukung Void belanja (`ACTIVE` → `VOID`) dengan pembalikan stok dan audit log.

### P04 — Master Resep / BOM per Produk (`/admin/produksi/resep`)
- Atur komposisi bahan baku per 1 batch produk (mis. 1 batch = 50 pcs), tampilkan rincian estimasi HPP per batch & per unit berdasarkan `avgUnitCost` bahan saat ini.
- Tombol **Terapkan ke HPP Produk** untuk memperbarui `products.hpp` (tercatat di audit log).

### P05 — Pencatatan Produksi Harian & Stock Batch (`/produksi`)
- Upgrade `/produksi` dari *read-only* menjadi ruang kerja aktif untuk `STAFF_PRODUKSI` (dan Admin/Owner):
  - Form **Catat Produksi Harian**: pilih produk, input jumlah jadi (`good`) + jumlah gagal (`reject`), bahan baku otomatis terisi dari resep (bisa disesuaikan dengan pemakaian aktual), simpan dalam transaksi atomik: potong stok bahan + buat `production_batches` (`qtyRemaining = qtyProduced`) + hitung Moving Average HPP produk.
  - Daftar batch produksi hari ini & riwayat + tombol Void untuk koreksi kesalahan input.

### P06 — Integrasi Distribusi Cabang (FIFO) & Retur Tutup Shift
- Saat Admin membuat alokasi stok ke cabang (`/admin/alokasi-stok`):
  - Tampilkan informasi stok siap kirim di dapur per produk.
  - Potong `production_batches.qtyRemaining` otomatis dari batch tertua (FIFO) bila stok dapur mencukupi (tetap mendukung operasional fleksibel dengan penanda bila stok dapur belum dicatat).
- Saat Admin memverifikasi setoran shift dengan sisa layak jual (`remainingGood > 0`):
  - Opsi otomatis mengembalikan sisa layak jual ke stok dapur (retur) dengan HPP Moving Average.

### P07 — Kartu Stok Bahan & Laporan Consumables per Pcs
- **Helper (`src/lib/inventory.ts`):** `MOVEMENT_TYPE_LABELS` (5 tipe mutasi), `isConsumableExpenseCategoryName()` (deteksi kategori pengeluaran shift berbasis kata kunci: minyak, bumbu, plastik, kemasan, packaging, gas, tusuk, box, cup, pendukung, bahan), dan `computeConsumablesBenchmark()` (biaya per pcs, rata-rata tertimbang, variance %, penanda > 130% rata-rata). [x]
- **Kartu stok (`src/queries/inventory-reports.ts` → `/admin/produksi/kartu-stok`):** `listRawMaterialMovements()` dengan filter tanggal WIB, bahan, unit usaha, tipe mutasi, pagination (default 50), ringkasan total mutasi/masuk/keluar, serta kolom harga satuan yang hanya tampil untuk pemegang `product_hpp:view`. [x]
- **Laporan consumables (`/admin/produksi/consumables`):** `getConsumablesReport()` menggabungkan belanja pusat `CONSUMABLE` + `PACKAGING` (ACTIVE) dengan pengeluaran shift `APPROVED` yang kategorinya terdeteksi otomatis, dibagi pcs terjual (`COMPLETED`); KPI gabungan & khusus cabang, transparansi kategori terpakai, benchmark per cabang urut biaya tertinggi, dan rincian belanja pusat. [x]
- **Navigasi & RBAC:** menu grup *Produksi* — **Kartu stok** (`inventory:view`) dan **Biaya consumables** (`reports:view` / `finance:view`, sehingga `STAFF_PRODUKSI` tidak melihat nominal rupiah). [x]
- **Test & docs:** unit test helper + benchmark (termasuk cabang 0 penjualan tanpa NaN), `pnpm typecheck` / `pnpm lint` / `pnpm test` lulus, serta roadmap diperbarui. [x]

> ✅ **Fase 2 Produksi & Inventori Dapur selesai 100% (`P01`–`P07`).**
