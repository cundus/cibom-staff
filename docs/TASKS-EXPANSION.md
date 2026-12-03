# Task List & Implementation Plan — Ekspansi Fitur (Sidebar, HPP, Keuangan, 5 Role & Permission)

Dibuat: 3 Des 2026 (diperbarui: 3 Des 2026). Status: `[ ]` belum, `[~]` dikerjakan, `[x]` selesai.

Dokumen ini mencatat adjustment dan fitur baru beserta rencana implementasi teknisnya yang diselaraskan dengan arsitektur CIBOM saat ini (Next.js App Router, Drizzle ORM + PostgreSQL, audit log append-only, dan aturan reversal tanpa hard-delete).

---

## Ringkasan Status & Urutan Eksekusi

| ID | Task | Prioritas | Estimasi | Tergantung | Status |
| --- | --- | --- | --- | --- | --- |
| E01 | Sidebar Desktop Collapsible & Sub-menu Accordion | P1 | M | — | [x] |
| E02 | Kolom HPP Produk & Snapshot HPP Transaksi | P1 | M | — | [ ] |
| E03 | Fitur Keuangan Sederhana (Laba Rugi Kasar & Buku Kas) | P1 | L | E02 | [ ] |
| E04 | Sistem 5 Role & Permission Level (`STAFF_PENJUALAN`, `STAFF_PRODUKSI`, `ADMIN`, `OWNER`, `DEVELOPER`) | P1 | XL | E01, E02, E03 | [ ] |

Urutan eksekusi yang disepakati: **E01 → E02 → E03 → E04**.
- **E01** murni UI/UX, tidak menyentuh DB, cepat selesai, dan langsung membuat navigasi siap menampung menu tambahan (Keuangan & Produksi).
- **E02** menyiapkan data HPP + snapshot transaksi agar perhitungan Laba Kotor pada **E03** akurat secara historis.
- **E03** membangun modul Keuangan Sederhana di atas role eksisting (`ADMIN`) dulu agar fitur keuangan bisa cepat dipakai sambil menyiapkan struktur menu & API-nya.
- **E04** ditaruh paling akhir karena cakupannya paling besar: refactor menyeluruh dari pengecekan role biner (`ADMIN`/`STAFF`) menjadi **permission-based RBAC** untuk **5 role** sekaligus (termasuk meng-cover modul Keuangan & HPP yang baru dibangun di E02–E03).

---

## Keputusan Desain yang Sudah Dikonfirmasi

1. **5 Role + Permission Level (E04):**
   - Daftar role: `STAFF_PENJUALAN`, `STAFF_PRODUKSI`, `ADMIN`, `OWNER`, `DEVELOPER`.
   - `DEVELOPER` memiliki seluruh akses setara `OWNER` (plus ruang untuk akses teknis/sistem di masa depan).
   - Otorisasi dibangun berbasis **permission / capability** (bukan hardcode `role === "..."` di banyak tempat), sehingga penambahan role atau penyesuaian hak akses ke depannya terpusat di satu definisi matriks permission.
2. **Halaman Awal `STAFF_PRODUKSI` (`/produksi`):**
   - Tahap awal **read-only dulu** (daftar produk aktif + ringkasan penjualan harian sebagai acuan kebutuhan produksi).
3. **Migrasi Akun `admin` di DB Produksi:**
   - Saat migrasi E04 dijalankan, akun `admin` eksisting di-upgrade menjadi `OWNER`, dan semua akun `STAFF` eksisting otomatis menjadi `STAFF_PENJUALAN`.

---

## Aturan Global Implementasi

1. **Migrasi PostgreSQL aman untuk produksi:** setiap perubahan enum (`ALTER TYPE ... RENAME VALUE` / `ADD VALUE`) dipisah per file migrasi bila ada constraint/default/update yang langsung memakainya (sudah didukung runner per-transaksi di `src/db/migrate.ts`).
2. **Tidak ada hard-delete data finansial:** catatan keuangan baru mengikuti pola reversal (`ACTIVE` → `VOID` dengan alasan min. 10 karakter + `audit_logs`).
3. **Audit log konsisten:** perubahan HPP produk, pembuatan/void catatan keuangan, serta perubahan role user wajib tercatat di `audit_logs` dalam `db.transaction` yang sama.
4. **Kerahasiaan data margin/keuangan:** `STAFF` / `STAFF_PENJUALAN` tidak boleh menerima data `hpp` atau mengakses laporan keuangan baik lewat UI maupun API.

---

## E01 — Sidebar Desktop Collapsible & Sub-menu Accordion

**Tujuan:** Membuat ruang kerja desktop lebih lega (terutama untuk tabel laporan dan keuangan) dengan sidebar yang bisa diciutkan ke mode ikon (icon rail), serta sub-menu panjang (seperti *Laporan penjualan* dan nantinya *Keuangan*) yang bisa dibuka-tutup.

### Rencana Implementasi

1. **State & Persistensi (`src/components/app-shell.tsx`)**
   - Tambah state `collapsed` (mode icon rail desktop) dan `expandedMenus` (map `href -> boolean` untuk item yang punya `children`).
   - Simpan preferensi ke `localStorage` (`cibom.sidebar.collapsed`, `cibom.sidebar.expanded`).
   - Pastikan bebas hydration mismatch: render awal default `false` saat SSR/first paint, lalu sinkronisasi di `useEffect`.
   - Tambah shortcut keyboard `Ctrl+B` / `Cmd+B` untuk toggle sidebar (abaikan saat fokus di `<input>`, `<textarea>`, atau elemen `contenteditable`).

2. **Tampilan Mode Ciut / Icon Rail (`lg` ke atas)**
   - Lebar `<aside>`: `w-[264px]` saat terbuka, `w-[76px]` saat ciut; wrapper konten mengikuti `lg:pl-[264px]` ↔ `lg:pl-[76px]` dengan `transition-[width,padding] duration-200`.
   - Header sidebar:
     - Terbuka: `<Logo variant="light" showTagline />` + tombol toggle (`PanelLeftClose`).
     - Ciut: `<LogoMark />` terpusat + tombol toggle (`PanelLeftOpen`).
   - Item navigasi saat ciut:
     - Sembunyikan label grup (`Pantau`, `Persetujuan`, dll.), sisakan garis pemisah tipis antar grup.
     - Tampilkan ikon terpusat dengan `Tooltip` (`src/components/ui/tooltip.tsx`) berisi label menu saat hover/focus.
     - Untuk item yang punya `children` (seperti *Laporan penjualan*), saat sidebar ciut, klik ikon membuka popover kecil daftar sub-menu atau navigasi ke halaman induk.
   - Kartu profil bawah saat ciut: tampilkan `<Avatar />` + tombol logout kompak dengan tooltip.

3. **Sub-menu Collapsible (saat Sidebar Terbuka)**
   - Item dengan `children` menampilkan tombol chevron (`ChevronDown` dengan rotasi) di sisi kanan untuk expand/collapse daftar `children`.
   - Otomatis terbuka bila `pathname` sedang aktif di salah satu `children`-nya.

4. **Verifikasi**
   - Cek viewport desktop (`lg`, `xl`) dan mobile (`sm`, `md` — bottom nav & sheet menu tetap utuh).
   - Cek halaman *focusedFlow* (`/shift`, `/shift/pos`) tetap bekerja normal.

### Checklist E01
- [x] Toggle expand/collapse sidebar desktop + persistensi `localStorage` tanpa hydration error.
- [x] Mode icon rail (`w-[76px]`) lengkap dengan `<LogoMark />`, tooltip label, dan footer profil kompak.
- [x] Sub-menu `children` bisa di-collapse/expand dan otomatis terbuka saat route anak aktif.
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm build` lulus.

---

## E02 — Kolom HPP untuk Produk & Snapshot HPP

**Tujuan:** Mencatat Harga Pokok Penjualan (HPP) per produk sebagai dasar perhitungan Laba Kotor di laporan keuangan kasar, dengan snapshot di level stok shift dan item transaksi agar perubahan HPP di masa depan tidak merusak histori laporan.

### Rencana Implementasi

1. **Skema Database & Migrasi (`src/db/schema.ts`, `drizzle/`)**
   - Tabel `products`:
     - Tambah kolom `hpp: integer("hpp").notNull().default(0)`.
     - Tambah CHECK constraint `products_hpp_non_negative` (`hpp >= 0`).
   - Tabel `shift_stock`:
     - Tambah kolom `unitHpp: integer("unit_hpp").notNull().default(0)` (snapshot dari `products.hpp` saat buka shift).
     - Tambah CHECK constraint `shift_stock_unit_hpp_non_negative` (`unit_hpp >= 0`).
   - Tabel `transaction_items`:
     - Tambah kolom `unitHpp: integer("unit_hpp").notNull().default(0)` (snapshot dari `shift_stock.unit_hpp` saat checkout).
     - Tambah CHECK constraint `transaction_items_unit_hpp_non_negative` (`unit_hpp >= 0`).
   - Generate migrasi Drizzle (`pnpm db:generate`). Semua kolom punya `DEFAULT 0`, aman untuk data existing.

2. **Validasi & Service**
   - `src/lib/validation.ts`:
     - Tambah `hpp` (`integerMoneySchema`, non-negative) pada `productSchema` (opsional default `0` agar alur tambah produk cepat tetap jalan) dan `productUpdateSchema` (wajib angka >= 0).
   - `src/services/products.ts`:
     - Simpan `hpp` di `createProduct` dan `updateProduct`.
     - Sertakan `hpp` dalam `before` / `after` payload `audit_logs`.
   - `src/services/shifts.ts` (`openShift`):
     - Copy `unitHpp: product.hpp` saat insert ke `shift_stock`.
   - `src/services/sales.ts` (`createSale`):
     - Copy `unitHpp: stock.unitHpp` saat insert ke `transaction_items`.

3. **Query & Keamanan API**
   - `src/queries/products.ts`: expose `hpp` di query admin produk; pastikan query untuk POS / kasir tidak mengirim `hpp`.
   - `src/app/api/products/route.ts` & `src/app/api/admin/products/[id]/route.ts`:
     - `GET /api/products`: hanya sertakan `hpp` jika pemanggil berhak (sementara `ADMIN`; di E04 memakai permission `product_hpp:view`).
     - `POST /api/products` dari kasir: paksa `hpp = 0` bila tidak berhak mengatur HPP.

4. **UI Admin Produk & Audit Log**
   - `src/app/(app)/admin/produk/product-manager.tsx`:
     - Tambah input `MoneyInput` untuk **HPP (Harga Modal)** di modal tambah & edit produk.
     - Tampilkan estimasi **Laba / unit** dan **Margin (%)** secara live di form (beri warning visual non-blocking jika `hpp > sellPrice`).
     - Tambah kolom **HPP** dan **Margin** di tabel daftar produk.
   - `src/app/(app)/admin/audit/page.tsx`:
     - Tambah label field `hpp: "HPP"` pada tampilan diff audit log.

5. **Pengujian**
   - Unit test validasi `hpp` (negatif ditolak, 0 diterima, integer saja).
   - Integrasi: ubah `products.hpp` → cek audit log → buka shift & buat transaksi → ubah `products.hpp` lagi → pastikan `transaction_items.unit_hpp` transaksi lama tidak berubah.

### Checklist E02
- [ ] Migrasi DB: `products.hpp`, `shift_stock.unit_hpp`, `transaction_items.unit_hpp` + CHECK constraint.
- [ ] Service `products`, `shifts`, `sales` menyimpan & melakukan snapshot HPP + audit log.
- [ ] UI `/admin/produk` mendukung input & tampilan HPP + margin; kasir tidak melihat HPP.
- [ ] Test validasi & integrasi lulus.

---

## E03 — Fitur Keuangan Sederhana (Laba Rugi Kasar & Buku Kas)

**Tujuan:** Memberi gambaran kesehatan finansial usaha secara cepat dan jujur — menggabungkan omzet & HPP penjualan, pengeluaran shift yang disetujui, serta pemasukan/pengeluaran umum di luar shift (bahan baku, sewa, listrik, gaji, dll.).

### Rencana Implementasi

1. **Skema Database & Migrasi (`src/db/schema.ts`, `drizzle/`)**
   - Enum baru:
     - `finance_entry_type`: `["INCOME", "EXPENSE"]`
     - `finance_entry_status`: `["ACTIVE", "VOID"]`
     - `finance_payment_method`: `["CASH", "TRANSFER", "QRIS"]`
   - Tabel baru `finance_entries` (catatan pemasukan/pengeluaran umum di luar shift):
     - `id` (uuid PK)
     - `entryDate` (`timestamp` with timezone, default now — tanggal transaksi keuangan)
     - `type` (`finance_entry_type`, not null)
     - `category` (`text`, not null — preset seperti "Bahan Baku", "Operasional", "Gaji", "Sewa", "Perlengkapan", "Pemasukan Lain", atau input bebas)
     - `branchId` (uuid nullable FK → `branches.id`, `null` = Pusat / Umum)
     - `paymentMethod` (`finance_payment_method`, not null, default `"CASH"`)
     - `amount` (`integer`, not null, CHECK `> 0`)
     - `description` (`text`, not null)
     - `note` (`text`, nullable)
     - `status` (`finance_entry_status`, not null, default `"ACTIVE"`)
     - `voidedAt`, `voidedById`, `voidReason` (CHECK konsisten seperti `transactions`)
     - `createdById` (uuid FK → `users.id`)
     - `createdAt`, `updatedAt`
     - Index: `(entryDate)`, `(type, status, entryDate)`, `(branchId)`.

2. **Service & Audit Log (`src/services/finance.ts`, `src/services/audit.ts`)**
   - Tambah entity & action audit:
     - `AUDIT_ENTITY_TYPES.FINANCE_ENTRY = "FINANCE_ENTRY"`
     - `AUDIT_ACTIONS.FINANCE_ENTRY_CREATE`, `AUDIT_ACTIONS.FINANCE_ENTRY_VOID`
   - `createFinanceEntry(input, actorId)`: validasi + insert + `recordAudit` dalam satu transaksi.
   - `voidFinanceEntry(id, actorId, reason)`: wajib alasan min. 10 karakter, guard `409` jika sudah `VOID`, update status + `recordAudit`.

3. **Query Keuangan (`src/queries/finance.ts`)**
   - `getProfitLossSummary({ from, to, branchId })`:
     - **Omzet Penjualan:** `SUM(transactions.total)` untuk transaksi `COMPLETED`.
     - **Total HPP:** `SUM(transaction_items.quantity * transaction_items.unit_hpp)` untuk transaksi `COMPLETED`.
     - **Item Tanpa HPP:** hitung jumlah item terjual dengan `unit_hpp = 0` untuk banner peringatan *"Ada X item terjual tanpa HPP — laba kotor bisa terlihat lebih tinggi"*.
     - **Laba Kotor:** `omzet - totalHpp` + `grossMarginPct`.
     - **Biaya Pengeluaran Shift:** `SUM(shift_expenses.amount)` untuk status `APPROVED`.
     - **Biaya Operasional Umum:** `SUM(finance_entries.amount)` untuk `type = 'EXPENSE'` & `status = 'ACTIVE'`.
     - **Pemasukan Lain:** `SUM(finance_entries.amount)` untuk `type = 'INCOME'` & `status = 'ACTIVE'`.
     - **Estimasi Laba Bersih Kasar:** `labaKotor + pemasukanLain - (biayaShift + biayaUmum)`.
     - **Breakdown per Produk:** nama produk, qty terjual, omzet, total HPP, laba kotor, margin %.
     - **Breakdown Biaya per Kategori:** gabungan kategori pengeluaran shift + kategori biaya umum.
   - `getCashflowSummary({ from, to, branchId })`:
     - Kas Masuk: Setoran tunai shift (`VERIFIED`) + QRIS (`VERIFIED`) + Pemasukan umum (`ACTIVE`).
     - Kas Keluar: Pengeluaran shift (`APPROVED`) + Pengeluaran umum (`ACTIVE`).
     - Arus Kas Bersih + catatan nilai yang masih `PENDING`.
   - `listFinanceEntries({ from, to, branchId, type, status, page })`: daftar paginated buku kas.

4. **API Routes**
   - `GET /api/admin/finance/entries` & `POST /api/admin/finance/entries`
   - `POST /api/admin/finance/entries/[id]/void`
   - `GET /api/admin/finance/export` (ekspor CSV Laba Rugi kasar & Buku Kas)
   - Sementara diproteksi `ADMIN` (dan di E04 langsung diarahkan ke permission `finance:view` / `finance:manage`).

5. **UI Keuangan (`src/app/(app)/admin/keuangan/**`)**
   - Tambah menu **Keuangan** di `src/lib/navigation.ts` dengan sub-menu collapsible:
     - `/admin/keuangan` — **Laba Rugi Kasar** (filter tanggal & cabang, KPI cards, banner peringatan HPP = 0, tabel margin per produk, tabel ringkasan biaya, ekspor CSV).
     - `/admin/keuangan/buku-kas` — **Buku Kas Umum** (catat pemasukan/pengeluaran di luar shift, filter, tombol Void dengan `ReversalDialog`).
     - `/admin/keuangan/arus-kas` — **Arus Kas** (ringkasan kas masuk vs kas keluar terverifikasi vs pending).
   - Tambah label audit `FINANCE_ENTRY_CREATE` / `FINANCE_ENTRY_VOID` di `/admin/audit`.

6. **Pengujian**
   - Unit test kalkulasi Laba Rugi kasar & validasi `financeEntrySchema`.
   - Integrasi: produk ber-HPP → jual → pengeluaran shift (approve) + biaya umum → verifikasi angka Omzet, HPP, Laba Kotor, Laba Bersih Kasar → void biaya umum → angka terkoreksi + audit log tercatat.

### Checklist E03
- [ ] Migrasi DB: tabel `finance_entries` + enum & CHECK constraints.
- [ ] Service `src/services/finance.ts` (create & void) + audit log.
- [ ] Query `src/queries/finance.ts` (Laba Rugi kasar, Arus Kas, Buku Kas).
- [ ] API routes `/api/admin/finance/**` + ekspor CSV.
- [ ] UI `/admin/keuangan`, `/admin/keuangan/buku-kas`, `/admin/keuangan/arus-kas` + menu sidebar.
- [ ] Test unit & integrasi lulus.

---

## E04 — Sistem 5 Role & Permission Level (`STAFF_PENJUALAN`, `STAFF_PRODUKSI`, `ADMIN`, `OWNER`, `DEVELOPER`)

**Tujuan:** Mengganti pengecekan role biner (`ADMIN`/`STAFF`) di seluruh aplikasi dengan arsitektur **permission-based RBAC** yang rapi, mendukung 5 role dengan level wewenang jelas, dan mudah diperluas tanpa perlu refactor besar lagi.

### Desain Permission Level (`src/lib/permissions.ts`)

Setiap role dipetakan ke sekumpulan permission eksplisit + `ROLE_LEVEL` (untuk hierarki pengelolaan akun):

| Role | Label UI | Level | Ringkasan Akses |
| --- | --- | :---: | --- |
| `STAFF_PENJUALAN` | Staff Penjualan | 10 | Operasional shift, POS, pengeluaran shift, riwayat shift sendiri (`/dashboard`, `/shift`, `/riwayat`). |
| `STAFF_PRODUKSI` | Staff Produksi | 10 | Ruang produksi read-only (`/produksi`: daftar produk aktif & ringkasan penjualan harian). |
| `ADMIN` | Admin | 50 | Dashboard `/admin`, semua laporan penjualan, persetujuan (pengeluaran, QRIS, setoran), reversal, master data (produk + HPP, cabang, kategori), keuangan sederhana, audit log, serta kelola akun level Staff (`STAFF_PENJUALAN` & `STAFF_PRODUKSI`). |
| `OWNER` | Owner | 90 | Seluruh akses `ADMIN` + kelola akun `ADMIN` & `OWNER` + penuh pada keuangan & data sensitif. |
| `DEVELOPER` | Developer | 100 | Seluruh akses setara `OWNER` + kelola semua role termasuk `DEVELOPER` + permission `system:developer` untuk kebutuhan teknis/diagnostik di masa depan. |

#### Daftar Permission Granular

| Permission Key | `STAFF_PENJUALAN` | `STAFF_PRODUKSI` | `ADMIN` | `OWNER` | `DEVELOPER` |
| --- | :---: | :---: | :---: | :---: | :---: |
| `shift:operate` | Ya | — | — | — | — |
| `production:view` | — | Ya | Ya | Ya | Ya |
| `admin:dashboard` | — | — | Ya | Ya | Ya |
| `reports:view` | — | — | Ya | Ya | Ya |
| `approvals:manage` | — | — | Ya | Ya | Ya |
| `reversal:manage` | — | — | Ya | Ya | Ya |
| `master:manage` | — | — | Ya | Ya | Ya |
| `product_hpp:view` | — | — | Ya | Ya | Ya |
| `product_hpp:edit` | — | — | Ya | Ya | Ya |
| `finance:view` | — | — | Ya | Ya | Ya |
| `finance:manage` | — | — | Ya | Ya | Ya |
| `audit:view` | — | — | Ya | Ya | Ya |
| `users:manage_staff` | — | — | Ya | Ya | Ya |
| `users:manage_privileged` (`ADMIN`/`OWNER`) | — | — | — | Ya | Ya |
| `users:manage_developer` | — | — | — | — | Ya |
| `system:developer` | — | — | — | — | Ya |

*(Catatan: jika suatu saat ingin membatasi `ADMIN` agar tidak melihat `finance:view` atau `product_hpp:view`, cukup hapus 1 baris permission dari array `ROLE_PERMISSIONS.ADMIN` di `src/lib/permissions.ts` — seluruh halaman, menu, dan API otomatis ikut berubah.)*

### Rencana Implementasi

1. **Skema Database & Migrasi Enum (`src/db/schema.ts`, `drizzle/`)**
   - Ubah `userRoleEnum` menjadi:
     `["STAFF_PENJUALAN", "STAFF_PRODUKSI", "ADMIN", "OWNER", "DEVELOPER"]` dengan default `"STAFF_PENJUALAN"`.
   - **Strategi 2 file migrasi SQL (aman dari Postgres `55P04`):**
     - **Migrasi A (DDL enum):**
       ```sql
       ALTER TYPE "public"."user_role" RENAME VALUE 'STAFF' TO 'STAFF_PENJUALAN';
       ALTER TYPE "public"."user_role" ADD VALUE IF NOT EXISTS 'STAFF_PRODUKSI';
       ALTER TYPE "public"."user_role" ADD VALUE IF NOT EXISTS 'OWNER';
       ALTER TYPE "public"."user_role" ADD VALUE IF NOT EXISTS 'DEVELOPER';
       ```
     - **Migrasi B (default kolom & promote akun `admin` eksisting ke `OWNER`):**
       ```sql
       ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'STAFF_PENJUALAN';
       UPDATE "users" SET "role" = 'OWNER' WHERE lower("username") = 'admin' AND "role" = 'ADMIN';
       ```

2. **Modul Permission & Auth (`src/lib/permissions.ts`, `src/lib/auth.ts`, `src/lib/api.ts`)**
   - Buat `src/lib/permissions.ts`:
     - `USER_ROLES`, `Role`, `Permission`, `ROLE_LABELS`, `ROLE_LEVELS`, `ROLE_PERMISSIONS`.
     - Helper murni (bisa dipakai di Server Component, API route, dan Client Component):
       - `hasPermission(role, permission)`
       - `hasAnyPermission(role, permissions)`
       - `canManageUserRole(actorRole, targetRole)`
       - `assignableRolesFor(actorRole)`
       - `homePathForRole(role)` (`STAFF_PENJUALAN` → `/dashboard`, `STAFF_PRODUKSI` → `/produksi`, lainnya → `/admin`).
   - Perbarui `src/lib/auth.ts`:
     - `requirePermission(permission)` → redirect ke `homePathForRole(user.role)` bila tidak punya izin.
     - `requireApiPermission(permission)` (atau helper di `src/lib/api.ts`) → kembalikan `401` bila belum login, `403` bila tidak punya izin.
     - Pertahankan alias tipis jika membantu keterbacaan (`requireSalesStaff` → `requirePermission("shift:operate")`, dll.).
   - Refactor seluruh pengecekan role di `src/app/**`, `src/app/api/**`, `src/components/app-shell.tsx`, dan `src/lib/navigation.ts` (item navigasi dicek lewat `permission` bukan hardcoded list role!).

3. **Halaman Awal `STAFF_PRODUKSI` — Read-Only (`/produksi`)**
   - Buat `src/app/(app)/produksi/page.tsx` diproteksi `requirePermission("production:view")`.
   - Tampilkan (read-only):
     - Ringkasan produk terjual hari ini & 7 hari terakhir (per produk, tanpa nominal keuangan/margin sensitif untuk `STAFF_PRODUKSI`).
     - Daftar katalog produk aktif (nama, kategori, status aktif).
     - Info singkat bahwa modul pencatatan produksi & bahan baku akan ditambahkan pada tahap berikutnya.
   - Tambah menu *Ruang produksi* → `/produksi` di `src/lib/navigation.ts` untuk permission `production:view` (untuk `STAFF_PRODUKSI` tampil sebagai halaman utama; untuk `ADMIN`/`OWNER`/`DEVELOPER` bisa diakses dari grup Pantau/Produksi).

4. **Manajemen Pengguna & Role (`/admin/staff`, `src/services/staff.ts`)**
   - `src/lib/validation.ts`: tambah field `role` pada `staffCreateSchema` dan `staffUpdateSchema`.
   - `src/services/staff.ts`:
     - Validasi `canManageUserRole(actorRole, targetRole)` (baik role lama maupun role baru saat update).
     - Guard:
       - Cegah user menonaktifkan dirinya sendiri atau menurunkan role-nya sendiri.
       - Cegah menonaktifkan/menurunkan akun `OWNER`/`DEVELOPER` aktif terakhir yang tersisa di sistem.
     - Naikkan `sessionVersion` otomatis bila `role` berubah (agar sesi lama langsung logout & permission baru langsung efektif).
     - Catat perubahan `role` di `audit_logs`.
   - `src/queries/users.ts`: kembalikan `role` untuk semua user dan tandai apakah baris dapat dikelola oleh `actorRole`.
   - `src/app/(app)/admin/staff/staff-manager.tsx`:
     - Dropdown pilih **Role** (dibatasi ke `assignableRolesFor(currentUser.role)`).
     - Filter berdasarkan role + badge role berwarna.
     - Baris akun dengan level di atas `actorRole` tampil read-only (tombol edit/nonaktif disembunyikan/disabled).
   - Perbarui `src/db/bootstrap-admin.ts` (buat `OWNER`) dan `src/db/seed.ts` (seed contoh akun untuk ke-5 role).

5. **Pengujian**
   - Unit test `tests/permissions.test.ts`: uji seluruh matriks `hasPermission`, `canManageUserRole`, `assignableRolesFor`, `homePathForRole`, dan konsistensi navigasi.
   - Integrasi:
     - `ADMIN` ditolak (`403`) saat mencoba membuat/mengedit akun `OWNER`/`DEVELOPER`.
     - `OWNER` bisa kelola `ADMIN`/`OWNER`, tapi ditolak (`403`) saat mencoba mengubah `DEVELOPER`.
     - `DEVELOPER` bisa kelola semua role dan mengakses seluruh fitur `OWNER`.
     - Ubah role user membatalkan sesi lama secara langsung.
     - `STAFF_PRODUKSI` bisa akses `/produksi`, tapi ditolak (`403`/redirect) di `/shift`, `/admin`, `/admin/keuangan`.
     - `STAFF_PENJUALAN` ditolak di `/produksi`, `/admin`, `/admin/keuangan`, dan tidak melihat `hpp` di API produk.

### Checklist E04
- [ ] Migrasi DB enum `user_role` (5 role) + promote akun `admin` ke `OWNER`.
- [ ] `src/lib/permissions.ts` + refactor `src/lib/auth.ts`, `src/lib/navigation.ts`, seluruh halaman & API routes ke permission-based.
- [ ] Halaman `/produksi` (read-only) untuk `STAFF_PRODUKSI`.
- [ ] Manajemen user `/admin/staff` mendukung 5 role + hierarki level + audit log.
- [ ] Update `seed.ts` & `bootstrap-admin.ts` + test unit & integrasi RBAC lulus.
