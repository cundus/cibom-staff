# CIBOM — Aplikasi Jualan Snack Gerobak

Aplikasi web fullstack untuk tracking penjualan harian CIBOM. Staff penjual membuka shift, mencatat transaksi dari HP dengan cepat, lalu menutup shift dengan ringkasan kas. Admin dapat memantau seluruh laporan dan mengelola akun staff, cabang, serta produk.

## Fitur utama

- **Login fleksibel** menggunakan email, nomor HP, atau username.
- **Alur shift harian**: buka shift → isi cabang → modal kas → stok hari ini → transaksi → tutup shift.
- **Kasir mobile-first** dengan pencarian produk, filter kategori, keranjang, pembayaran tunai/QRIS, hitung kembalian, dan pencegahan oversell.
- **Ringkasan tutup shift** otomatis: omzet, tunai, QRIS, transaksi, item terjual, kas seharusnya, uang fisik, dan selisih kas.
- **Riwayat shift** staff lengkap dengan detail transaksi, rekap stok, dan tombol cetak.
- **Panel admin**: ringkasan harian, laporan per rentang/cabang/staff, tren omzet, performa cabang, produk terlaris, ekspor CSV.
- **Master data**: admin dapat mengelola staff, cabang, dan produk. Staff juga bisa menambah cabang/produk baru langsung saat buka shift.
- **Kontrol akses**: staff hanya dapat melihat shift miliknya; seluruh endpoint admin dilindungi role check di server.
- **Satu shift aktif per staff** dijaga oleh partial unique index PostgreSQL.
- **Stok aman saat transaksi bersamaan** dengan row locking dan validasi stok di database.

## Tech stack

| Layer | Teknologi |
| --- | --- |
| Framework | Next.js 16 (App Router, Route Handlers), React 19, TypeScript |
| Styling | Tailwind CSS 4, Lucide icons, Sonner |
| Database | PostgreSQL 16 + Drizzle ORM |
| Auth | Session JWT di cookie HttpOnly (`jose`) + bcrypt |
| Validasi | Zod |

## Menjalankan lokal

Prasyarat: Node.js 20+, pnpm, dan Docker (atau PostgreSQL lokal).

```bash
# 1. Nyalakan PostgreSQL (port host 5434)
docker compose up -d

# 2. Siapkan environment
cp .env.example .env
# Ganti SESSION_SECRET dengan nilai acak minimal 32 karakter:
# openssl rand -base64 48

# 3. Install dependency
pnpm install

# 4. Generate migration, migrate, dan isi data demo
pnpm db:setup

# 5. Jalankan aplikasi
pnpm dev
```

Buka [http://localhost:3000](http://localhost:3000).

Jika PostgreSQL sudah berjalan di `localhost:5434` (misalnya container `cibom-postgres`), lewati langkah `docker compose up -d`. Sesuaikan `DATABASE_URL` di `.env` bila memakai kredensial lain.

### Akun demo

| Role | Username | Password | Catatan |
| --- | --- | --- | --- |
| Admin | `admin` | `admin123` | Pantau laporan & kelola master data |
| Staff | `rina` | `staff123` | Belum punya shift aktif — cocok untuk mencoba alur buka shift |
| Staff | `dimas` | `staff123` | Memiliki shift aktif hari ini |

Login juga bisa memakai email demo (`admin@cibom.id`, `rina@cibom.id`, `dimas@cibom.id`) atau nomor HP (`081200000001`, dst.).

> Data demo hanya untuk pengembangan. Hapus akun demo dan ganti password sebelum dipakai di produksi.

## Scripts

| Command | Fungsi |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` | Build produksi |
| `pnpm start` | Menjalankan hasil build |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript tanpa emit |
| `pnpm db:generate` | Generate migration Drizzle dari schema |
| `pnpm db:migrate` | Jalankan migration |
| `pnpm db:seed` | Reset & isi ulang data demo (destruktif) |
| `pnpm db:setup` | Generate + migrate + seed |
| `pnpm db:studio` | Buka Drizzle Studio |

## Alur bisnis

```text
Login
  → Dashboard
  → Buka shift (cabang, modal kas, stok awal + harga)
  → Kasir: pilih produk → bayar tunai/QRIS → stok berkurang
  → Tutup shift: isi uang fisik
  → Ringkasan penjualan & rekonsiliasi kas
```

Perhitungan kas:

```text
Kas seharusnya = modal kas awal + total penjualan tunai
Selisih kas    = uang fisik dihitung − kas seharusnya
```

Penjualan QRIS tidak masuk ke kas fisik. Harga jual dan stok di-snapshot saat shift dibuka, sehingga perubahan master produk tidak mengubah shift berjalan.

## Struktur proyek

```text
src/
  app/
    (app)/                 # Area login-protected dengan shell navigasi
      dashboard/           # Beranda staff
      shift/open/          # Wizard buka shift
      shift/pos/           # Kasir mobile-first
      shift/close/         # Tutup shift & hitung kas
      shifts/[id]/         # Ringkasan shift (staff & admin)
      riwayat/             # Riwayat shift staff
      admin/               # Ringkasan, laporan, staff, cabang, produk
      profil/
    api/                   # Route handlers tipis: auth → validasi → panggil service
    login/
  components/              # Shell, logo, UI primitives
  db/                      # Schema Drizzle, koneksi, migrate, seed
  queries/                 # Baca data per domain (shifts, sales, reports, dashboard, master)
  services/                # Aturan bisnis & penulisan data (shift, transaksi, master, laporan)
  lib/                     # Auth, validasi, format, navigasi, API helper
drizzle/                   # SQL migration yang ter-generate
docs/                      # Dokumentasi proyek (lihat bagian Dokumentasi)
```

Pembagian lapisan:

- **`src/queries/`** — hanya `SELECT`. Satu file per domain, tanpa aturan bisnis. Dipakai oleh page (server component) dan service.
- **`src/services/`** — logic bisnis dan semua `INSERT`/`UPDATE` (termasuk transaksi DB & locking). Error yang boleh dilihat user dilempar sebagai `ServiceError(message, status, fields?)`.
- **`src/app/api/**/route.ts`** — cek sesi/role, parse body dengan Zod, panggil service, lalu `handleRouteError(error)` di `catch`.

Import per file (`@/queries/shifts`, `@/services/sales`) atau lewat barrel (`@/queries`, `@/services`).

## Dokumentasi

| Dokumen | Isi |
| --- | --- |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Rencana fitur per fase dan target struktur navigasi |
| [`docs/UI-KIT.md`](docs/UI-KIT.md) | Komponen UI (CIBOM + shadcn/ui), token warna, cara menambah komponen |
| [`docs/AUDIT-FRAUD.md`](docs/AUDIT-FRAUD.md) | Audit celah fraud dan urutan penanganannya |
| [`docs/REVERSAL-AUDIT.md`](docs/REVERSAL-AUDIT.md) | Audit reversal/koreksi untuk setiap aksi yang mengubah data |
| [`docs/TASKS-REVERSAL.md`](docs/TASKS-REVERSAL.md) | Task list implementasi reversal & koreksi aksi |

Dokumen baru diletakkan di `docs/`. Hanya `README.md` dan `AGENTS.md` (dibuat ulang oleh `next dev`) yang tetap di root.

## Endpoint penting

| Method | Endpoint | Akses |
| --- | --- | --- |
| `POST` | `/api/auth/login` | Publik |
| `POST` | `/api/auth/logout` | Login |
| `POST` | `/api/branches` | Login (staff dapat tambah saat buka shift) |
| `POST` | `/api/products` | Login (staff dapat tambah saat buka shift) |
| `POST` | `/api/shifts` | Staff |
| `POST` | `/api/shifts/:id/transactions` | Staff pemilik shift |
| `POST` | `/api/shifts/:id/close` | Staff pemilik shift |
| `POST` | `/api/admin/staff` | Admin |
| `PATCH` | `/api/admin/staff/:id` | Admin |
| `PATCH` | `/api/admin/branches/:id` | Admin |
| `PATCH` | `/api/admin/products/:id` | Admin |
| `GET` | `/api/admin/reports/export` | Admin |

## Database produksi

Koneksi database produksi dipisahkan dari database lokal:

- `.env` — database development lokal (diabaikan Git).
- `.env.production` — database produksi (diabaikan Git).

Isi `.env.production`:

```dotenv
DATABASE_URL=postgresql://...
SESSION_SECRET=<secret-acak-minimal-32-karakter>
```

Terapkan migrasi ke database produksi:

```bash
pnpm db:migrate:prod
```

Buat akun admin pertama (hanya bisa dijalankan jika database belum memiliki
admin). Contoh di PowerShell:

```powershell
$env:BOOTSTRAP_ADMIN_NAME="Nama Admin"
$env:BOOTSTRAP_ADMIN_USERNAME="admin"
$env:BOOTSTRAP_ADMIN_PASSWORD="password-kuat-minimal-8-karakter"
$env:BOOTSTRAP_ADMIN_EMAIL="admin@domain.com"   # opsional
$env:BOOTSTRAP_ADMIN_PHONE="0812xxxxxxx"        # opsional
pnpm db:bootstrap-admin:prod
Remove-Item Env:BOOTSTRAP_ADMIN_PASSWORD
```

Untuk bash/zsh, set variabel yang sama sebelum `pnpm db:bootstrap-admin:prod`.
Script ini tidak mencetak password dan tidak mengisi data demo.

Lalu build dan jalankan aplikasi dalam mode produksi:

```bash
pnpm build
pnpm start
```

> **Penting:** jangan menjalankan `pnpm db:seed` terhadap database produksi. Perintah tersebut menghapus seluruh tabel dan mengisi data demo. Database produksi saat ini sudah memiliki skema yang dimigrasikan, tetapi belum berisi akun pengguna atau data bisnis.

## Catatan produksi

- Gunakan HTTPS agar `Secure` cookie aktif.
- Ganti `SESSION_SECRET` dan jangan commit `.env`.
- Ganti password akun demo atau hapus data demo.
- Backup PostgreSQL secara berkala; data omzet dan rekonsiliasi kas adalah data bisnis.
- Aplikasi menggunakan zona waktu `Asia/Jakarta` untuk tanggal, laporan, dan pengelompokan omzet harian.

## Verifikasi

Sudah diverifikasi dengan `pnpm typecheck`, `pnpm lint`, dan `pnpm build`. Alur end-to-end juga diuji melalui browser: login staff, buka shift, transaksi tunai/QRIS, tutup shift, login admin, filter laporan, ekspor CSV, dan CRUD master data.
