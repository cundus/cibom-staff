# Task List & Implementation Plan — Otomasi Serverless (Auto-Delete File & Auto-Close Shift)

Dibuat: 7 Desember 2026. Status: `[ ]` belum, `[~]` dikerjakan, `[x]` selesai.  
Target infrastruktur: **100% Serverless tanpa VPS** (Vercel Cron / GitHub Actions `schedule` → API route terproteksi `CRON_SECRET`).

> **30 Des 2026:** A01 dan A02 selesai dengan keputusan pemilik: ditutup jam 02.00 WIB (semula 00.00, diubah pemilik di hari yang sama), uang dan barang "belum diisi" (`null`), bukan 0. Kode: `src/services/nightly-check.ts`, `src/lib/nightly.ts`, `/api/cron/nightly`, `vercel.json`. Permintaan pertama setelah jam 00.00 juga menjalankannya, jadi tetap bekerja tanpa `CRON_SECRET`. Rancangan A02 di bawah sudah tidak berlaku.

---

## Ringkasan Status & Urutan Eksekusi

| ID | Task | Prioritas | Estimasi | Tergantung | Status |
| --- | --- | :---: | :---: | --- | :---: |
| A01 | Fondasi Cron Serverless (`CRON_SECRET`, helper auth cron & sistem actor di Audit Log) | P1 | S | — | [x] |
| A02 | Auto-Close Shift Terbengkalai (`autoCloseStaleShifts` + endpoint cron) | P1 | M | A01 | [x] |
| A03 | Auto-Delete Foto Bukti Kedaluwarsa (`cleanupExpiredProofFiles` + sinkronisasi DB) | P1 | M | A01 | [ ] |
| A04 | Penjadwalan Tanpa VPS (`vercel.json` / GitHub Actions workflow) & Dry-Run | P1 | S | A02, A03 | [ ] |
| A05 | Dokumentasi Env, Monitoring Hasil & Unit/Integration Test | P2 | S | A02, A03, A04 | [ ] |

---

## Keputusan Desain yang Perlu Dikonfirmasi Sebelum Eksekusi

Sebelum mulai coding, konfirmasi parameter bisnis berikut:

1. **Retensi Foto Bukti (`PROOF_RETENTION_DAYS`):**
   - Rekomendasi default: **90 hari** (env configurable).
   - Syarat aman penghapusan: hanya hapus foto pada transaksi QRIS yang sudah `VERIFIED` / `VOID` dan pengeluaran yang sudah `APPROVED` / `REJECTED` (jangan pernah hapus bukti yang masih `PENDING` atau `DISPUTED`).
2. **Aturan Auto-Close Shift (`SHIFT_AUTO_CLOSE_HOURS` / Cutoff Harian):**
   - Opsi A (Rekomendasi): tutup otomatis shift `OPEN` yang dibuka **lebih dari 18 jam** (atau env `SHIFT_AUTO_CLOSE_HOURS=18`) — aman jika ada operasional lewat tengah malam.
   - Opsi B: tutup otomatis seluruh shift `OPEN` yang `opened_at` berasal dari **hari kemarin (WIB)** saat cron berjalan pukul `00:15 WIB`.
3. **Pemicu Jadwal (Scheduler):**
   - **Vercel Cron (`vercel.json`)**: native, paling simpel. Di paket Vercel Hobby (gratis) maksimal 1× sehari (cukup jika kedua job digabung dalam 1 endpoint `/api/cron/maintenance`).
   - **GitHub Actions (`.github/workflows/cron-maintenance.yml`)**: gratis, bisa jalan per jam / beberapa kali sehari walau di Vercel Hobby.

---

## A01 — Fondasi Cron Serverless & Sistem Actor di Audit Log

### Rencana Implementasi
1. **Env & Validasi Auth Cron (`src/lib/cron.ts`):**
   - Tambah env `CRON_SECRET` di `.env.example` (minimal 32 karakter acak).
   - Helper `assertCronAuthorized(request: Request)` memakai perbandingan *constant-time* (`crypto.timingSafeEqual`) terhadap header `Authorization: Bearer <CRON_SECRET>`.
   - Tolak `401 Unauthorized` jika header salah/kosong, dan `503 Service Unavailable` jika `CRON_SECRET` belum dikonfigurasi di server.
2. **Dukungan Aktor Sistem di Audit Log (`src/services/audit.ts`, `/admin/audit`):**
   - Kolom `audit_logs.actor_id` di `src/db/schema.ts` sudah nullable; ubah tipe `AuditInput.actorId` menjadi `string | null`.
   - Tambah konstanta aksi baru di `AUDIT_ACTIONS`:
     - `SHIFT_AUTO_CLOSE: "SHIFT_AUTO_CLOSE"`
     - `PROOF_FILE_AUTO_DELETE: "PROOF_FILE_AUTO_DELETE"`
   - Perbarui tampilan `/admin/audit` agar `actorId === null` ditampilkan jelas sebagai **`Sistem (Otomatis)`**.

### Checklist A01
- [ ] `src/lib/cron.ts` dengan *constant-time* bearer verification + support query `?dryRun=1`.
- [ ] Update `AuditInput.actorId` (`string | null`), tambah `AUDIT_ACTIONS`, dan label `Sistem (Otomatis)` di `/admin/audit`.
- [ ] Update `.env.example` (`CRON_SECRET`, `PROOF_RETENTION_DAYS`, `SHIFT_AUTO_CLOSE_HOURS`).

---

## A02 — Auto-Close Shift Terbengkalai

### Rencana Implementasi
1. **Service (`src/services/maintenance.ts` atau perluasan `src/services/shifts.ts`):**
   - Fungsi `autoCloseStaleShifts({ maxOpenHours, dryRun, limit })`:
     - Cari semua shift `status = 'OPEN'` yang melewati batas waktu (default `openedAt < now - maxOpenHours`, atau batas hari WIB sesuai opsi terpilih), batasi per batch (mis. `limit = 20`) agar aman dari timeout *serverless*.
     - Untuk tiap shift, jalankan transaksi atomik (pola sama dengan `forceCloseShift`):
       - Kunci baris shift (`FOR UPDATE SKIP LOCKED` agar aman jika dipicu bersamaan).
       - Hitung ulang total penjualan & pengeluaran via `getShiftTotals(shiftId, tx)`.
       - Set `status = 'CLOSED'`, `closedAt = new Date()`, `closingCash = 0` (atau sesuai kebijakan), `expectedCash`, `cashDifference`, `settlementStatus = 'PENDING'` (tetap masuk antrian verifikasi setoran Admin).
       - Tambah catatan di `notes`: `"[Auto-close sistem] Shift melewati batas waktu buka."` (append jika sudah ada catatan).
       - Catat `audit_logs` dengan `actorId: null`, `action: "SHIFT_AUTO_CLOSE"`, `before`/`after` lengkap.
     - Jika `dryRun = true`, hanya kembalikan daftar kandidat shift tanpa melakukan mutasi DB.
2. **Penanda Visual di UI:**
   - Di `/admin/persetujuan/setoran` dan `/shifts/[id]`, shift yang ditutup otomatis tetap tampil menonjol di antrian `PENDING` agar Admin memverifikasi stok fisik retur & setoran uang tunainya.

### Checklist A02
- [ ] Service `autoCloseStaleShifts` dengan row locking (`FOR UPDATE SKIP LOCKED`) dan mode `dryRun`.
- [ ] Audit log `SHIFT_AUTO_CLOSE` dalam transaksi DB yang sama.
- [ ] Ringkasan hasil eksekusi (`checked`, `closed`, `failed`, `shiftIds`).

---

## A03 — Auto-Delete Foto Bukti Kedaluwarsa

### Rencana Implementasi
1. **Service (`src/services/maintenance.ts`):**
   - Fungsi `cleanupExpiredProofFiles({ retentionDays, batchSize, dryRun })`:
     - Hitung cutoff `cutoffDate = now - retentionDays` (default 90 hari).
     - Batasi `batchSize` (default `50` file per eksekusi) agar total durasi request tetap jauh di bawah timeout fungsi Vercel.
     - **Kandidat 1 — Foto QRIS (`transactions`):**
       - `qris_photo_key IS NOT NULL`
       - `created_at < cutoffDate`
       - `status = 'VOID' OR qris_status = 'VERIFIED'` *(jangan hapus `PENDING` / `DISPUTED`)*.
     - **Kandidat 2 — Foto Struk Pengeluaran (`shift_expenses`):**
       - `receipt_photo_key IS NOT NULL`
       - `created_at < cutoffDate`
       - `status IN ('APPROVED', 'REJECTED')` *(jangan hapus `PENDING`)*.
     - Untuk setiap kandidat (saat `dryRun = false`):
       1. Panggil `deleteProofObject(key)` dari `src/lib/storage.ts` (sudah mendukung `local`, `s3`/R2, dan `cloudinary` private authenticated).
       2. Jika penghapusan di storage berhasil (atau file memang sudah `404`/tidak ada), update kolom `qris_photo_key = null` / `receipt_photo_key = null` di DB.
       3. Jika storage error sementara (mis. network/rate limit), skip update DB agar dicoba ulang pada jadwal berikutnya (idempoten).
     - Catat 1 ringkasan `audit_logs` (`action: "PROOF_FILE_AUTO_DELETE"`, `actorId: null`) berisi jumlah & daftar key yang dihapus.
2. **Keamanan UI & DB Constraint:**
   - Verifikasi constraint DB: `transactions_qris_photo_only_qris` dan kolom `shift_expenses.receipt_photo_key` tetap valid saat key di-set `null`.
   - Verifikasi UI (`ProofThumbnail` di detail transaksi, persetujuan QRIS, dan pengeluaran) tetap rapi saat foto sudah kedaluwarsa/dihapus (tidak memicu broken image).

### Checklist A03
- [ ] Service `cleanupExpiredProofFiles` (batch-limited, idempoten, aman untuk Cloudinary/R2/local).
- [ ] Hanya menghapus bukti dari record yang sudah selesai direview (`VERIFIED`/`VOID`/`APPROVED`/`REJECTED`).
- [ ] Verifikasi UI tidak menampilkan broken image saat key sudah `null`.
- [ ] Audit log ringkasan penghapusan (`PROOF_FILE_AUTO_DELETE`).

---

## A04 — Endpoint Cron & Penjadwalan Tanpa VPS

### Rencana Implementasi
1. **Endpoint API:**
   - `GET /api/cron/maintenance` (dan/atau endpoint terpisah `/api/cron/auto-close-shifts` & `/api/cron/cleanup-files`):
     - `export const dynamic = "force-dynamic";`
     - `export const maxDuration = 60;` *(sesuaikan batas paket Vercel)*
     - Validasi `assertCronAuthorized(request)`.
     - Jalankan `autoCloseStaleShifts` lalu `cleanupExpiredProofFiles`, kembalikan JSON ringkasan status & durasi eksekusi.
2. **Konfigurasi Scheduler (pilih salah satu atau keduanya):**
   - **Opsi 1 — Vercel Cron (`vercel.json`):**
     ```json
     {
       "crons": [
         {
           "path": "/api/cron/maintenance",
           "schedule": "15 17 * * *"
         }
       ]
     }
     ```
     *(Catatan: jadwal cron menggunakan UTC; `17:15 UTC` = `00:15 WIB`.)*
   - **Opsi 2 — GitHub Actions (`.github/workflows/cron-maintenance.yml`):**
     - Trigger `on.schedule` + `workflow_dispatch` (bisa dijalankan manual kapan saja untuk tes).
     - Memanggil `curl -fsS -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}" "${{ secrets.APP_URL }}/api/cron/maintenance"`.

### Checklist A04
- [ ] Route `src/app/api/cron/maintenance/route.ts` dengan proteksi `CRON_SECRET` & mode `dryRun`.
- [ ] Konfigurasi `vercel.json` dan/atau `.github/workflows/cron-maintenance.yml`.
- [ ] Uji manual via `curl` dengan `?dryRun=1` sebelum diaktifkan penuh.

---

## A05 — Testing & Dokumentasi Operasional

### Rencana Implementasi
1. **Unit Test (`tests/cron-maintenance.test.ts`):**
   - Validasi `assertCronAuthorized` (token benar, salah, kosong, env belum diset).
   - Validasi perhitungan cutoff retensi & jam auto-close.
2. **Integration Test:**
   - Auto-close hanya menutup shift `OPEN` yang melewati batas waktu, tidak menyentuh shift baru/sudah tutup, mencatat `audit_logs`, dan tetap `settlementStatus = 'PENDING'`.
   - Cleanup file hanya menghapus bukti yang sudah lewat retensi & status selesai direview, serta tetap membiarkan `PENDING`/`DISPUTED` utuh.
   - Simulasi gagal hapus di storage tidak menghapus key di DB.
3. **Dokumentasi:**
   - Perbarui `docs/ROADMAP.md` setelah implementasi selesai.

### Checklist A05
- [ ] Unit test & integration test lulus (`pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`).
- [ ] Panduan setup `CRON_SECRET` di Vercel / GitHub Secrets.
