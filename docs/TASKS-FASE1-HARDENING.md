# Task List & Implementation Plan — Fase 1: Hardening Operasional

Dibuat: 4 Desember 2026. Status: `[ ]` belum, `[~]` dikerjakan, `[x]` selesai.  
Acuan konteks bisnis & aturan lengkap: [`docs/future/PRD-FASE1-HARDENING.md`](future/PRD-FASE1-HARDENING.md).

---

## Ringkasan Status & Urutan Eksekusi

| ID | Task | Prioritas | Estimasi | Tergantung | Status |
| --- | --- | :---: | :---: | --- | :---: |
| H01 | Fondasi Storage Privat & Kompresi Foto Klien (`src/lib/storage.ts`) | P1 | M | — | [x] |
| H02 | Foto Bukti QRIS (Wajib) & Pengeluaran (Per Kategori) | P1 | M | H01 | [x] |
| H03 | Skema & Layanan Alokasi Stok Harian (2 Pintu, Selisih Terima, Override & Fallback) | P1 | XL | — | [x] |
| H04 | UI Alokasi Stok Admin (`/admin/alokasi-stok`) & Refactor Buka Shift Staff + Modal Kas Default 0 | P1 | L | H03 | [x] |
| H05 | Restock Tengah Shift (2 Arah: Request Staff & Kirim Admin) + Retur/Waste Tutup Shift | P1 | L | H03, H04 | [x] |
| H06 | Koreksi Metode Pembayaran Mandiri Berpagar (`CASH ↔ QRIS`, 15 Menit & Audit) | P1 | M | H02 | [x] |
| H07 | Pencatatan Setoran H+1 (*Tanggal Uang Diterima* & Antrian Belum Disetor) | P1 | S | — | [x] |
| H08 | Pengajuan Master (`PENDING`) untuk Produk & Cabang dari Staff (`F02`) | P2 | M | — | [x] |
| H09 | Halaman Live *Shift Berjalan* (`/admin/shift-berjalan`) | P2 | M | H03, H05 | [x] |
| H10 | Badge Counter Antrian di Menu Persetujuan & Alokasi (`AppShell`) | P2 | S | H03, H05, H08 | [x] |
| H11 | Pagination Detail Shift & Laporan + `pnpm test` & CI (`TECH-FIXES` T24–T26) | P2 | M | — | [x] |

Urutan eksekusi yang disarankan:
- **Gelombang 1 (Alokasi & Alur Shift Inti):** `H03 → H04 → H05` *(dampak operasional paling besar untuk client)*
- **Gelombang 2 (Bukti Foto, Koreksi Bayar & Setoran H+1):** `H01 → H02 → H06` & `H07`
- **Gelombang 3 (Kontrol Live, Pengajuan Master, Badge & Kualitas):** `H08 → H09 → H10 → H11`

*(Catatan: Gelombang 1 dan Gelombang 2 relatif independen — `H07` bahkan bisa dikerjakan kapan saja lebih dulu jika ingin cepat merapikan setoran H+1.)*

---

## Aturan Global Implementasi Fase 1

1. **Siap disambung ke Fase 2 (FIFO):** Tabel `stock_allocation_items` dirancang bersih agar di Fase 2 tinggal menambah kolom nullable `production_batch_id` tanpa mengubah alur buka shift/restock.
2. **Migrasi PostgreSQL aman produksi:** Setiap enum baru/ubah dipisah bila langsung dipakai di default/constraint; semua kolom baru di tabel eksisting wajib nullable atau punya `DEFAULT` aman.
3. **Audit log wajib:** Override alokasi, resolusi selisih terima, koreksi metode bayar oleh staff, approve/reject pengajuan master, dan perubahan flag kategori pengeluaran wajib dicatat ke `audit_logs` dalam `db.transaction` yang sama.
4. **Row locking & invariant stok:** Semua mutasi `shift_stock` (termasuk restock & resolusi selisih) dan `transactions` (koreksi metode bayar) wajib mengunci baris `shifts` (`FOR UPDATE`) dan menjaga `sold_qty <= opening_stock + restocked_qty`.
5. **Permission-based RBAC:** Tambah permission baru bila perlu di `src/lib/permissions.ts` (mis. `allocations:manage` atau gunakan `approvals:manage` / `master:manage` secara konsisten — default aktif untuk `ADMIN`, `OWNER`, `DEVELOPER`).

---

## H01 — Fondasi Storage Privat & Kompresi Foto Klien

**Acuan PRD:** §3.5 *Upload Foto Bukti & Object Storage Privat*.

### Rencana Implementasi
1. **Abstraksi Storage (`src/lib/storage.ts`):**
   - Interface seragam: `uploadProofImage({ buffer, mimeType, folder, filename })`, `getProofObject(key)`, `deleteProofObject(key)`.
   - Provider utama: **S3-compatible (Cloudflare R2)** memakai `@aws-sdk/client-s3` lewat env `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`.
   - Fallback development lokal (hanya saat `NODE_ENV !== "production"` dan env S3 kosong): simpan di folder lokal `.storage/` (tambahkan ke `.gitignore`) agar dev & testing lokal tetap jalan tanpa kredensial cloud.
   - Validasi ketat di server: hanya `image/jpeg`, `image/png`, `image/webp`, ukuran maks. `2 MB`, generate key acak (`<folder>/<yyyy-mm>/<uuid>.<ext>`), hindari path traversal.
2. **API Upload & Akses Privat:**
   - `POST /api/uploads/proof` (login required): terima `multipart/form-data`, validasi, simpan, kembalikan `{ key }`.
   - `GET /api/files/[...key]` (login required + cek permission/kepemilikan): stream gambar dengan header `Cache-Control: private, max-age=3600` dan `X-Content-Type-Options: nosniff`.
3. **Helper Kompresi Klien (`src/lib/image-compress.ts`) & Komponen `ProofUploadInput` (`src/components/proof-upload-input.tsx`):**
   - Kompres otomatis via `<canvas>` (maks. sisi terpanjang `1280px`, WebP/JPEG quality `0.75`).
   - UI mobile-friendly (`capture="environment"` opsional + pilih galeri), preview thumbnail, tombol hapus/ganti, indikator loading & error.

### Checklist H01
- [x] `src/lib/storage.ts` (R2/S3 + fallback dev `.storage/`) + `.env.example` diperbarui.
- [x] `POST /api/uploads/proof` & `GET /api/files/[...key]` dengan proteksi sesi/permission.
- [x] `src/lib/image-compress.ts` & komponen `ProofUploadInput`.
- [x] Unit test validasi MIME/ukuran/key path traversal.

---

## H02 — Foto Bukti QRIS (Wajib) & Pengeluaran (Per Kategori)

**Acuan PRD:** §3.5 *Upload Foto Bukti & Object Storage Privat*.

### Rencana Implementasi
1. **Skema DB & Migrasi (`src/db/schema.ts`, `drizzle/`):**
   - `expense_categories`: tambah `requireReceiptPhoto: boolean("require_receipt_photo").notNull().default(false)`.
   - `shift_expenses`: tambah `receiptPhotoKey: text("receipt_photo_key")`.
   - `transactions`: tambah `qrisPhotoKey: text("qris_photo_key")` + CHECK `payment_method = 'QRIS' or qris_photo_key is null`.
2. **Validasi & Service:**
   - `src/services/expense-categories.ts`: dukung `requireReceiptPhoto` pada create/update + audit log.
   - `src/services/expenses.ts` (`createShiftExpense`): cek kategori terpilih; bila `requireReceiptPhoto === true` dan `receiptPhotoKey` kosong → lempar `ServiceError("Kategori ini mewajibkan foto struk.", 400)`.
   - `src/services/sales.ts` (`createSale`): bila `paymentMethod === "QRIS"` dan `qrisPhotoKey` kosong → lempar `ServiceError("Foto bukti QRIS wajib diunggah.", 400)`.
3. **UI:**
   - `/admin/kategori-pengeluaran`: toggle *Wajib foto struk* di form tambah/edit & badge di daftar.
   - POS (`pos-screen.tsx`): tampilkan `ProofUploadInput` wajib saat metode `QRIS` dipilih.
   - Form pengeluaran shift (`shift-expenses.tsx`): tampilkan `ProofUploadInput` (label *Wajib* atau *Opsional* mengikuti kategori terpilih).
   - Halaman persetujuan (`/admin/persetujuan/qris`, `/admin/persetujuan/pengeluaran`) & detail transaksi/shift: tampilkan thumbnail foto bukti + modal zoom (*lightbox*).

### Checklist H02
- [x] Migrasi DB `require_receipt_photo`, `receipt_photo_key`, `qris_photo_key`.
- [x] Enforce wajib foto QRIS & per-kategori pengeluaran di server.
- [x] UI upload di POS/pengeluaran + preview lightbox di halaman admin & detail shift.
- [x] Test validasi & integrasi lulus.

---

## H03 — Skema & Layanan Alokasi Stok Harian (2 Pintu, Selisih Terima, Override & Fallback)

**Acuan PRD:** §3.1 *Alokasi Stok Harian (Model 2 Pintu) & Buka Shift*.

### Rencana Implementasi
1. **Skema DB & Migrasi (`src/db/schema.ts`, `drizzle/`):**
   - Enum baru:
     - `stock_allocation_type`: `["INITIAL", "RESTOCK"]`
     - `stock_allocation_status`: `["PENDING", "RECEIVED", "DISCREPANCY", "RESOLVED", "CANCELLED"]`
   - Tabel baru `stock_allocations`:
     - `id` (uuid PK)
     - `allocationDate` (`text` `YYYY-MM-DD` WIB, not null)
     - `type` (`stock_allocation_type`, not null, default `"INITIAL"`)
     - `branchId` (uuid nullable FK → `branches.id` — boleh null di Pintu 2)
     - `staffId` (uuid nullable FK → `users.id` — boleh null di Pintu 2)
     - `shiftId` (uuid nullable FK → `shifts.id` — terisi saat dipakai buka shift / restock)
     - `status` (`stock_allocation_status`, not null, default `"PENDING"`)
     - `note`, `discrepancyNote`, `resolveNote` (text nullable)
     - `createdById`, `receivedById`, `resolvedById` (uuid nullable FK → `users.id`)
     - `receivedAt`, `resolvedAt`, `createdAt`, `updatedAt` (timestamp with timezone)
     - CHECK minimal salah satu `branchId` atau `staffId` terisi (`branch_id is not null or staff_id is not null`).
     - Index: `(allocationDate, status)`, `(staffId, status)`, `(branchId, status)`, `(shiftId)`.
   - Tabel baru `stock_allocation_items`:
     - `id` (uuid PK)
     - `allocationId` (uuid FK → `stock_allocations.id` cascade)
     - `productId` (uuid FK → `products.id` restrict)
     - `productName` (text snapshot), `unitPrice` (integer snapshot), `unitHpp` (integer snapshot)
     - `allocatedQty` (integer, CHECK `> 0`)
     - `reportedQty` (integer nullable, CHECK `>= 0` — diisi staff bila lapor selisih)
     - `approvedQty` (integer nullable, CHECK `>= 0` — diisi admin saat resolve selisih)
     - Unique `(allocationId, productId)`.
   - Update tabel `shifts`:
     - Tambah `isFallbackAllocation: boolean("is_fallback_allocation").notNull().default(false)`.
   - Update tabel `shift_stock`:
     - Tambah `restockedQty: integer("restocked_qty").notNull().default(0)` (CHECK `>= 0`).
     - Tambah `wasteQty: integer("waste_qty").notNull().default(0)` (CHECK `>= 0`).
     - Perbarui CHECK `shift_stock_sold_within_opening` menjadi `sold_qty >= 0 and sold_qty <= (opening_stock + restocked_qty)`.
2. **Service (`src/services/allocations.ts` & update `src/services/shifts.ts`):**
   - `createStockAllocation(input, actorId)`: buat alokasi `INITIAL` (2 pintu: `branchId` dan/atau `staffId`), snapshot harga & HPP dari master `products`, catat audit log.
   - `overrideStockAllocation(id, input, actorId)`: hanya boleh saat status `PENDING`; ubah `branchId`, `staffId`, atau daftar item; catat `before`/`after` di `audit_logs`.
   - `cancelStockAllocation(id, actorId, reason)`: hanya saat `PENDING`.
   - Update `openShift`:
     - **Mode Alokasi (`allocationId` diberikan):** lock baris `stock_allocations`, validasi masih `PENDING` & cocok dengan staff/cabang, lengkapi `branchId`/`staffId` bila sebelumnya kosong (Pintu 2), buat `shifts` & `shift_stock` memakai **`allocatedQty` (angka Admin!)**. Jika staff mengirim `discrepancies` (`reportedQty != allocatedQty`), set status alokasi ke `DISCREPANCY` + simpan `reportedQty` & `discrepancyNote`; jika tidak, set `RECEIVED`.
     - **Mode Fallback (`allocationId` kosong):** izinkan input manual seperti sebelumnya, set `shifts.isFallbackAllocation = true`, catat audit log / flag anomali.
   - `resolveAllocationDiscrepancy(allocationId, decision, actorId)`:
     - `APPROVE_STAFF`: lock `shifts` & `shift_stock`; validasi `soldQty <= newTotalQty` (jika sudah terlanjur terjual melebihi angka staff, tolak `409` dengan pesan jelas); update `openingStock` (atau `restockedQty`) + `approvedQty`, set status `RESOLVED`, catat `audit_logs`.
     - `KEEP_ADMIN`: set `approvedQty = allocatedQty`, status `RESOLVED`, catat `audit_logs`.
3. **Query (`src/queries/allocations.ts`):**
   - `listAllocationsForAdmin({ date, status, branchId, staffId })`
   - `getAvailableAllocationsForStaff(staffId, date)` (mengembalikan alokasi `PENDING` milik `staffId` ATAU alokasi terbuka di cabang tanpa `staffId`).
   - `getAllocationDetail(id)`
4. **API Routes:**
   - `GET/POST /api/admin/allocations`
   - `PATCH /api/admin/allocations/[id]` (override)
   - `POST /api/admin/allocations/[id]/cancel`
   - `POST /api/admin/allocations/[id]/resolve`
   - `GET /api/allocations/available` (untuk staff di halaman buka shift)

### Checklist H03
- [x] Migrasi DB: `stock_allocations`, `stock_allocation_items`, kolom baru di `shifts` & `shift_stock`, update CHECK constraint.
- [x] Service `allocations.ts` + refactor `openShift` (alokasi 2 pintu, selisih tetap angka Admin, fallback flag).
- [x] API routes + audit log (`ALLOCATION_CREATE`, `ALLOCATION_OVERRIDE`, `ALLOCATION_RESOLVE`, `ALLOCATION_CANCEL`).
- [x] Test integrasi: Pintu 1, Pintu 2, override, selisih terima (tetap 50 → approve jadi 48 → guard soldQty), dan fallback manual.

---

## H04 — UI Alokasi Stok Admin & Refactor Buka Shift Staff + Modal Kas Default 0

**Acuan PRD:** §3.1 *Alokasi Stok Harian & Buka Shift*.

### Rencana Implementasi
1. **Halaman Admin `/admin/alokasi-stok`:**
   - Tambah menu **Alokasi stok** di `src/lib/navigation.ts` (grup `Pantau` atau `Operasional`, permission `approvals:manage` / `master:manage`).
   - Filter tanggal (default hari ini), status (`PENDING`, `DISCREPANCY`, `RECEIVED`, `RESOLVED`), cabang, staff.
   - Form buat alokasi cepat (pilih Cabang dan/atau Staff, daftar produk aktif dengan input qty cepat, tombol *Salin dari kemarin* opsional).
   - Modal **Override** (ubah Staff/Cabang/qty saat `PENDING`) & modal **Review Selisih** (bandingkan `Admin` vs `Lapor Staff` + catatan → tombol *Setujui Angka Staff* / *Pertahankan Angka Admin*).
2. **Refactor Halaman Buka Shift (`/shift/open`, `open-shift-form.tsx`):**
   - Tampilkan kartu **Paket Stok dari Admin** jika ada alokasi tersedia hari ini.
   - Staff cukup cek daftar barang → tombol **Terima & Buka Shift** atau toggle **Ada Selisih** (tampilkan input qty fisik diterima + catatan per item).
   - Jika alokasi Pintu 2 (belum ada cabang), tampilkan pemilih cabang; jika sudah dikunci Pintu 1, tampilkan cabang sebagai *read-only*.
   - **Modal Kas Awal:** default `0`, diletakkan di bagian ringkas opsional (*"Modal kas awal: Rp 0 — Ubah jika ada"*).
   - **Tombol Fallback Darurat:** *"Belum ada alokasi dari Admin? Buka shift manual"* dengan banner peringatan bahwa shift akan ditandai *"Tanpa Alokasi Admin"*.
3. **Penanda Anomali di Laporan & Detail Shift:**
   - Tampilkan badge merah **`Tanpa Alokasi Admin`** & **`Selisih Terima`** di `/admin/laporan/shift`, `/shifts/[id]`, dan `/admin`.

### Checklist H04
- [x] Halaman `/admin/alokasi-stok` lengkap (list, buat, override, cancel, resolve selisih).
- [x] Refactor `/shift/open` (auto-fill dari alokasi, lapor selisih, modal kas default 0, fallback manual).
- [x] Badge anomali di detail shift & daftar riwayat shift.
- [x] Verifikasi tampilan mobile (`360px–430px`) mengikuti standar `TASKS-UI-MOBILE.md`.

---

## H05 — Restock Tengah Shift (2 Arah) + Retur/Waste Tutup Shift

**Acuan PRD:** §3.2 *Restock Tengah Shift* & §3.3 *Retur Sisa ke Dapur & Waste saat Tutup Shift*.

### Rencana Implementasi
1. **Skema DB & Migrasi (`restock_requests`):**
   - Enum `restock_request_status`: `["PENDING", "FULFILLED", "REJECTED", "CANCELLED"]`.
   - Tabel `restock_requests`: `id`, `shiftId` (FK → `shifts.id`), `requestedById` (FK → `users.id`), `items` (`jsonb`: `{ productId, productName, requestedQty }[]`), `note`, `status`, `handledById`, `handledAt`, `handleNote`, `allocationId` (nullable FK → `stock_allocations.id`), `createdAt`.
2. **Service & API Restock:**
   - `createRestockRequest(shiftId, items, note, staffId)` → `POST /api/shifts/[id]/restock-requests`.
   - `sendRestockAllocation(shiftId, items, note, adminId, requestId?)` → `POST /api/admin/shifts/[id]/restock` (membuat `stock_allocations` bertipe `RESTOCK`, status `PENDING`, jika dari request otomatis tandai request `FULFILLED`).
   - `rejectRestockRequest(requestId, reason, adminId)` → `POST /api/admin/restock-requests/[id]/reject`.
   - `confirmRestockAllocation(allocationId, discrepancies?, staffId)` → `POST /api/shifts/[id]/restocks/[allocationId]/confirm`:
     - Lock `shifts` & `shift_stock`.
     - Tambah `shift_stock.restocked_qty += allocatedQty` (atau insert baris `shift_stock` baru dengan `opening_stock = 0, restocked_qty = allocatedQty` jika produk baru belum ada di shift — sesuaikan CHECK `opening_stock >= 0 and (opening_stock + restocked_qty) > 0`!).
     - Jika ada `discrepancies`, status alokasi `DISCREPANCY` (angka tetap pakai Admin sampai disetujui lewat `resolveAllocationDiscrepancy`).
3. **Retur & Waste Tutup Shift:**
   - Update `closeShift` (`src/services/shifts.ts`) & `closeShiftSchema`: terima `physicalStock` (fisik retur layak jual ke dapur) + `wasteQty` (default `0`) + catatan bila `wasteQty > 0`.
   - Perbarui seluruh query & laporan stok (`src/queries/shifts.ts`, `src/queries/reports.ts`, `/admin/laporan/stok`, `/admin/persetujuan/setoran`) agar memperhitungkan:
     - `totalStock = openingStock + restockedQty`
     - `expectedRemaining = openingStock + restockedQty - soldQty`
     - `stockDiff = (physicalStock + wasteQty) - expectedRemaining`
4. **UI:**
   - Di `/shift/pos` & `/shift`: tombol **Minta Restock** + banner notifikasi jika ada kiriman `RESTOCK` `PENDING` untuk dikonfirmasi staff.
   - Di `/shift/close`: kolom *Retur ke Dapur* + opsi *Rusak/Waste*.
   - Di `/admin/alokasi-stok` & `/admin/persetujuan/setoran`: antrian *Request Restock*, aksi *Kirim Restock*, serta ringkasan *Retur & Waste* saat verifikasi setoran.

### Checklist H05
- [x] Migrasi DB `restock_requests` + penyesuaian CHECK `shift_stock` (`opening_stock >= 0 and opening_stock + restocked_qty > 0`).
- [x] Service & API restock 2 arah + konfirmasi & selisih terima restock.
- [x] Update tutup shift & semua laporan stok untuk `restockedQty` dan `wasteQty`.
- [x] Test integrasi restock tengah shift + oversell guard + hitung selisih stok akhir.

---

## H06 — Koreksi Metode Pembayaran Mandiri Berpagar

**Acuan PRD:** §3.4 *Koreksi Metode Pembayaran Mandiri Berpagar*.

### Rencana Implementasi
1. **Skema DB & Migrasi (`transactions`):**
   - Tambah `originalPaymentMethod: paymentMethodEnum("original_payment_method")` (terisi saat pertama kali diubah).
   - Tambah `paymentMethodChangedAt`, `paymentMethodChangedById`, `paymentMethodChangeReason`.
   - Tambah `paymentMethodChangeCount: integer("payment_method_change_count").notNull().default(0)`.
2. **Service (`src/services/sales.ts` — `changeSalePaymentMethod`):**
   - Validasi: transaksi milik shift `OPEN` milik staff pemanggil, status `COMPLETED`, dan `now - createdAt <= 15 menit` (konstanta `PAYMENT_CORRECTION_WINDOW_MINUTES = 15`).
   - Validasi arah:
     - `CASH → QRIS`: wajib `reason` (min. 5 karakter), wajib `qrisReference` (atau isi sesuai aturan) + wajib `qrisPhotoKey`; set `qrisStatus = "PENDING"`, `cashReceived = total`, `changeAmount = 0`.
     - `QRIS → CASH`: wajib `reason`, terima `cashReceived >= total`, hitung `changeAmount`, bersihkan `qrisStatus = null`, `qrisReference = null`, `qrisPhotoKey = null`.
   - Lock baris `shifts` (`FOR UPDATE`), perbarui `totalCashSales` & `totalQrisSales` secara atomik, increment `paymentMethodChangeCount`, catat `audit_logs` (`TRANSACTION_PAYMENT_METHOD_CHANGE`).
3. **API & UI:**
   - `PATCH /api/shifts/[id]/transactions/[txId]/payment-method`.
   - Di riwayat transaksi shift (POS / `/shifts/[id]`): tampilkan tombol *Ubah Metode Bayar* hanya pada transaksi yang masih dalam jendela 15 menit & shift `OPEN`.
   - Tampilkan badge **`Diubah staff`** di daftar/detail transaksi + banner peringatan merah di detail shift & laporan bila jumlah ubah `CASH → QRIS` dalam 1 shift `> 3`.

### Checklist H06
- [x] Migrasi DB kolom jejak perubahan metode pembayaran di `transactions`.
- [x] Service `changeSalePaymentMethod` + row lock + audit log + endpoint API.
- [x] UI dialog ubah metode bayar (dengan `ProofUploadInput` saat ke QRIS) + badge & penanda anomali `> 3x`.
- [x] Test integrasi: sukses dalam 15 menit (2 arah), ditolak lewat 15 menit, ditolak saat shift `CLOSED`, konsistensi total kas/QRIS shift.

---

## H07 — Pencatatan Setoran H+1 (*Tanggal Uang Diterima* & Antrian Belum Disetor)

**Acuan PRD:** §3.7 *Pencatatan Setoran H+1*.

### Rencana Implementasi
1. **Skema DB & Migrasi (`shifts`):**
   - Tambah `settlementReceivedDate: timestamp("settlement_received_date", { withTimezone: true })` (nullable; backfill untuk data `VERIFIED` lama dari `settled_at`).
2. **Service & Validasi:**
   - Update `verifyShiftSettlement` (`src/services/settlement.ts` / `shifts.ts`): terima `receivedDate` opsional (default `new Date()`), simpan ke `settlementReceivedDate`, catat di `audit_logs`.
   - Pastikan saat reopen setoran (`R06`), `settlementReceivedDate` ikut di-reset ke `null`.
3. **UI (`/admin/persetujuan/setoran` & `/admin/laporan/kas`):**
   - Tambah input tanggal **Tanggal Uang Diterima** (default hari ini) di form verifikasi setoran.
   - Tampilkan berdampingan secara jelas: **Tanggal Shift** vs **Tanggal Uang Diterima** (plus badge selisih hari mis. `H+1`, `H+2` bila berbeda).
   - Tab/filter **Belum Disetor (`PENDING`)** diurutkan dari shift terlama agar setoran menggantung langsung tampak.

### Checklist H07
- [x] Migrasi DB `settlement_received_date` + backfill data lama.
- [x] Update service verifikasi & reopen setoran + audit log.
- [x] Update UI `/admin/persetujuan/setoran` & laporan kas.

---

## H08 — Pengajuan Master (`PENDING`) dari Staff (`F02`)

**Acuan PRD:** §3.6 *Pengajuan Master (`PENDING`)*.

### Rencana Implementasi
1. **Skema DB & Migrasi (`master_requests`):**
   - Enum `master_request_type`: `["PRODUCT", "BRANCH"]`
   - Enum `master_request_status`: `["PENDING", "APPROVED", "REJECTED"]`
   - Tabel `master_requests`: `id`, `type`, `status`, `payload` (`jsonb`), `requestedById`, `reviewedById`, `reviewedAt`, `reviewNote`, `createdEntityId` (uuid nullable), `createdAt`.
2. **Service & API:**
   - Ubah `POST /api/products` & `POST /api/branches`: jika pemanggil tidak punya permission `master:manage`, tolak `403` (arahkan ke endpoint pengajuan).
   - Buat `POST /api/master-requests` (staff penjualan) & `GET /api/admin/master-requests`, `POST /api/admin/master-requests/[id]/review` (admin/owner dengan `approvals:manage` + `master:manage`).
   - Saat Admin klik **Setujui**, Admin bisa melengkapi/mengoreksi `sellPrice` & `hpp` (untuk produk) sebelum sistem otomatis membuat record di `products`/`branches` + `audit_logs` dalam 1 transaksi.
3. **UI:**
   - Halaman baru `/admin/persetujuan/master` + tambah item di `src/lib/navigation.ts` (grup `Persetujuan`).
   - Di `/shift/open` (mode fallback): ubah tombol *Tambah produk/cabang* menjadi *Ajukan produk/cabang ke Admin*.

### Checklist H08
- [x] Migrasi DB `master_requests`.
- [x] Tutup celah `POST /api/products` & `POST /api/branches` dari non-`master:manage`.
- [x] Service, API, dan UI `/admin/persetujuan/master` + audit log.
- [x] Test otorisasi & alur pengajuan → approve/reject.

---

## H09 — Halaman Live *Shift Berjalan* (`/admin/shift-berjalan`)

**Acuan PRD:** §3.7 *Live Shift Berjalan*.

### Rencana Implementasi
1. **Query (`src/queries/live-shifts.ts`):**
   - Ambil seluruh shift `status = 'OPEN'` beserta: info cabang & staff, jam buka, penanda `isFallbackAllocation`, status selisih terima alokasi, jumlah `restock_requests` `PENDING`, omzet berjalan (tunai & QRIS), jumlah pengeluaran `PENDING`, serta jumlah produk dengan sisa stok `<= 5` / habis.
2. **UI (`/admin/shift-berjalan/page.tsx`):**
   - Tambah menu **Shift berjalan** di `src/lib/navigation.ts` (grup `Pantau`, permission `admin:dashboard`).
   - Kartu/baris per shift aktif dengan indikator anomali yang mencolok, tombol **Refresh**, serta aksi cepat: *Kirim Restock*, *Lihat Detail*, dan *Tutup Paksa*.

### Checklist H09
- [x] Query `getLiveOpenShifts()`.
- [x] Halaman `/admin/shift-berjalan` + menu navigasi.
- [x] Verifikasi desktop & mobile.

---

## H10 — Badge Counter Antrian di Menu Persetujuan & Alokasi (`AppShell`)

**Acuan PRD:** §3.7 *Badge Counter di Menu Persetujuan & Alokasi*.

### Rencana Implementasi
1. **Query Ringan (`src/queries/nav-badges.ts`):**
   - Buat `getPendingNavBadges(permissions)` yang hanya menjalankan query `COUNT(*)` ringan (memanfaatkan partial index `PENDING` yang sudah ada) bila user memiliki permission `approvals:manage`:
     - `/admin/persetujuan/pengeluaran`: `shift_expenses` berstatus `PENDING`
     - `/admin/persetujuan/qris`: `transactions` dengan `status = 'COMPLETED'` & `qris_status = 'PENDING'`
     - `/admin/persetujuan/setoran`: `shifts` dengan `settlement_status = 'PENDING'`
     - `/admin/persetujuan/master`: `master_requests` berstatus `PENDING`
     - `/admin/alokasi-stok`: `stock_allocations` berstatus `DISCREPANCY` + `restock_requests` berstatus `PENDING`
   - Kembalikan map `Record<string, number>` (hanya sertakan key yang nilainya `> 0`).
2. **Integrasi Layout & Shell (`src/app/(app)/layout.tsx`, `src/components/app-shell.tsx`):**
   - Panggil `getPendingNavBadges(user.permissions)` di `AppLayout` (Server Component) dan teruskan sebagai prop `navBadges` ke `AppShell`.
   - Render badge angka (format `99+` jika `> 99`, sembunyikan jika `0`):
     - **Sidebar desktop terbuka:** pill badge kontras di kanan label menu.
     - **Sidebar desktop ciut (icon rail):** badge/dot ringkas di sudut kanan atas ikon + ikut tampil di `Tooltip`.
     - **Mobile:** tampil di daftar item dalam sheet **Menu**, plus indikator dot/total pada tombol **Menu** di bottom nav bila ada antrian `> 0`.
   - Pastikan badge otomatis terbarui saat Admin menyelesaikan aksi persetujuan (`router.refresh()`).

### Checklist H10
- [x] Query `getPendingNavBadges` efisien (paralel & hanya jalan untuk role yang punya `approvals:manage`).
- [x] Badge tampil rapi di sidebar desktop (terbuka & ciut) serta sheet Menu & bottom nav mobile.
- [x] Badge langsung berkurang setelah aksi approve/reject/verify (`router.refresh()`).

---

## H11 — Pagination Detail Shift & Laporan + `pnpm test` & CI

**Acuan PRD:** §2 *Pagination & Fondasi Teknis P3* (`TECH-FIXES.md` T24–T26).

### Rencana Implementasi
1. **Pagination Detail Shift (`/shifts/[id]`):**
   - Hapus batas statis 200 transaksi di `getShiftDetail`; tambahkan pagination server-side (`page`, `pageSize = 50`) memakai komponen `Pagination` yang sudah ada.
   - Cek halaman laporan `/admin/laporan/transaksi` dan `/admin/laporan/shift` agar konsisten paginated.
2. **Testing & CI:**
   - Tambah script `"test"` di `package.json` untuk menjalankan unit test di `tests/`.
   - Tambah workflow `.github/workflows/ci.yml` yang menjalankan `pnpm typecheck`, `pnpm lint`, `pnpm test`, dan `pnpm build` pada setiap push/PR.

### Checklist H11
- [x] Pagination detail shift & verifikasi laporan besar.
- [x] Script `pnpm test` berjalan bersih tanpa butuh DB untuk unit test.
- [x] `.github/workflows/ci.yml` aktif dan lulus.
