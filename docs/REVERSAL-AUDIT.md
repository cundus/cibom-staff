# Audit Reversal Aksi

Terakhir diperbarui: 2 Desember 2026 (R01–R10 selesai).

Dokumen ini memeriksa seluruh aksi yang mengubah data (endpoint `POST`/`PATCH`/`DELETE` dan tombol UI-nya) dan menilai apakah sudah ada jalur **reversal** — koreksi resmi setelah aksi tersimpan — bila terjadi kesalahan. Rencana eksekusinya ada di [`TASKS-REVERSAL.md`](TASKS-REVERSAL.md).

**Definisi**

- **Reversal** = aksi eksplisit untuk membatalkan/mengoreksi aksi sebelumnya, dengan alasan dan jejak siapa/waktu. Bukan edit langsung ke database.
- **Sebagian** = efek finansial bisa dikompensasi lewat status lain, tetapi data aslinya tidak bisa dibatalkan/dikoreksi.
- **Tidak perlu** = read-only, idempoten, atau efeknya bisa dipulihkan lewat aksi normal (mis. login ulang, aktifkan lagi).

**Ringkasan**

| Kategori | Aksi |
| --- | --- |
| Sudah punya reversal eksplisit | Void transaksi penjualan (R02), reopen shift tutup (R03), reopen keputusan pengeluaran (R04), reopen rekonsiliasi QRIS (R05), reopen verifikasi setoran (R06), batalkan pengeluaran `PENDING` (R07), dan batalkan shift salah buka (R08) |
| Sebagian (kompensasi finansial) | Tolak pengeluaran, tandai QRIS `DISPUTED`, snapshot tutup shift + kewajiban final dihitung ulang |
| Tidak perlu reversal | Login/logout, cabut sesi, lihat/ekspor laporan, tambah/ubah cabang, produk, staff, kategori |
| **Belum ada, perlu reversal** | — (semua aksi inti sudah punya jalur koreksi) |

Sejak R01, `audit_logs` mencatat aktor, aksi, entity, alasan, serta nilai sebelum/sesudah dan bisa dilihat di *Sistem › Audit log*. Transaksi punya status `COMPLETED/VOID`; shift dan pengeluaran punya status `CANCELLED` untuk pembatalan dengan alasan. Reopen shift memakai `CLOSED → OPEN` + `reopen_count`, reopen setoran memakai `VERIFIED → PENDING` + `settlement_reopen_count`. Reopen keputusan pengeluaran dan QRIS kembali ke `PENDING` dengan `*_reopen_count` dan alasan. Status `REOPENED` belum ada; enum QRIS tetap `PENDING/VERIFIED/DISPUTED`.

Sejak R09, semua tombol reversal memakai komponen bersama `ReversalDialog` (`src/components/reversal-dialog.tsx`): alasan wajib minimal 10 karakter, ringkasan dampak nominal/status, konfirmasi, serta pesan `403/409` yang menyarankan memuat ulang halaman. Penanda status memakai `ReversalBadge` (`src/components/reversal-badge.tsx`) dengan label konsisten **Dibatalkan**, **Dibuka kembali**, dan **Menunggu review ulang** di detail shift, detail transaksi, antrian persetujuan, riwayat, dan laporan. Tombol koreksi yang bergantung pada setoran disembunyikan bila setoran sudah `VERIFIED` dan diarahkan ke halaman *Setoran shift* (R06).

## 1. Auth dan sesi

| Aksi | Endpoint / UI | Efek | Reversal | Status |
| --- | --- | --- | --- | --- |
| Login | `POST /api/auth/login` | Buat cookie sesi, catat/bersihkan `login_attempts` | Logout | Tidak perlu |
| Logout | `POST /api/auth/logout` | Hapus cookie sesi | Login lagi | Tidak perlu |
| Cabut semua sesi staff | `DELETE /api/admin/staff/[id]/sessions` | Naikkan `session_version`, semua JWT lama mati | Staff login ulang | Tidak perlu |

## 2. Data master

| Aksi | Endpoint / UI | Efek | Reversal | Status |
| --- | --- | --- | --- | --- |
| Tambah/ubah cabang | `POST /api/branches`, `PATCH /api/admin/branches/[id]` | Insert/update; nonaktif via `isActive` | Ubah lagi / aktifkan lagi | Tidak perlu (soft) |
| Tambah/ubah produk | `POST /api/products`, `PATCH /api/admin/products/[id]` | Insert/update; nonaktif via `isActive` | Ubah lagi / aktifkan lagi | Tidak perlu (soft) |
| Tambah/ubah staff | `POST /api/admin/staff`, `PATCH /api/admin/staff/[id]` | Insert/update, reset password, nonaktif | Ubah lagi / aktifkan lagi | Tidak perlu (soft) |
| Tambah/ubah kategori pengeluaran | `POST/PATCH /api/admin/expense-categories` | Insert/update, ubah batas nominal, nonaktif | Ubah lagi / aktifkan lagi | Tidak perlu (soft) |

Catatan: semuanya tidak pernah di-hard-delete, jadi tidak ada data yatim. Namun perubahan master **menimpa nilai lama tanpa riwayat**; salah ubah harga/nama hanya bisa ditebak dari ingatan. Ini kebutuhan audit log, bukan reversal transaksi.

## 3. Shift dan kasir

| # | Aksi | Endpoint / UI | Efek data | Reversal saat ini | Status | Prioritas |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Buka shift | `POST /api/shifts` + `PATCH /api/admin/shifts/[id]/cancel` | Insert `shifts` + `shift_stock` (stok awal, harga snapshot) | **Sudah:** admin membatalkan shift `OPEN` yang belum punya transaksi/pengeluaran (alasan wajib); shift tersimpan `CANCELLED` dan tidak masuk laporan | **Selesai (R08)** | P2 |
| 2 | Catat transaksi penjualan | `POST /api/shifts/[id]/transactions` + `PATCH /api/admin/transactions/[id]/void` | Insert `transactions` + `transaction_items`, tambah `sold_qty`, ubah kas/kewajiban setor | **Sudah:** admin menandai `VOID` + alasan (shift harus `OPEN`); `sold_qty` dipulihkan, laporan/CSV/QRIS mengabaikan transaksi VOID | **Selesai (R02)** | **P1** |
| 3 | Catat pengeluaran shift | `POST /api/shifts/[id]/expenses` + `PATCH .../expenses/[expenseId]/cancel` | Insert `shift_expenses` (PENDING), kurangi kas laci | **Sudah:** staff membatalkan pengeluaran `PENDING` miliknya, admin boleh milik siapa pun (alasan wajib, shift `OPEN`); status `CANCELLED` tidak dihitung di kas/laporan | **Selesai (R07)** | P2 |
| 4 | Tutup shift + hitung stok fisik | `POST /api/shifts/[id]/close` + `PATCH /api/admin/shifts/[id]/reopen` | Snapshot total, `closing_cash`, `cash_difference`, `physical_stock`, status `CLOSED` | **Sudah:** admin membuka kembali shift (alasan wajib, sebelum setoran `VERIFIED`); stok fisik dikosongkan dan snapshot lama masuk audit log. Tutup ulang menghitung ulang snapshot | **Selesai (R03)** | **P1** |

Catatan: menolak pengeluaran setelah shift tutup **tidak** mengubah snapshot `expected_cash`, tetapi kewajiban setor final dihitung ulang dari status review saat laporan/verifikasi. Ini kompensasi, bukan reversal.

## 4. Persetujuan admin

| # | Aksi | Endpoint / UI | Efek data | Reversal saat ini | Status | Prioritas |
| --- | --- | --- | --- | --- | --- | --- |
| 5 | Setujui/tolak pengeluaran | `PATCH /api/admin/expenses/[id]` + `PATCH /api/admin/expenses/[id]/reopen` | `status` final, `reviewed_by`, `reviewed_at`, `review_note` | **Sudah:** keputusan `APPROVED/REJECTED` dibuka kembali ke `PENDING` (alasan wajib, sebelum setoran `VERIFIED`); nilai lama masuk audit log | **Selesai (R04)** | **P1** |
| 6 | Rekonsiliasi QRIS | `PATCH /api/admin/transactions/[id]/qris` + `PATCH /api/admin/transactions/[id]/qris/reopen` | `PENDING` → `VERIFIED`/`DISPUTED` final, referensi & catatan | **Sudah:** keputusan dibuka kembali ke `PENDING` (alasan wajib, transaksi tidak `VOID`, setoran belum `VERIFIED`); nilai lama masuk audit log | **Selesai (R05)** | **P1** |
| 7 | Verifikasi setoran shift | `PATCH /api/admin/shifts/[id]/settlement` + `PATCH /api/admin/shifts/[id]/settlement/reopen` | `settlement_status = VERIFIED`, `actual_settlement`, `settled_by`, `settled_at` | **Sudah:** admin membuka kembali setoran `VERIFIED` (alasan wajib); nilai lama masuk audit log, shift kembali ke antrian verifikasi | **Selesai (R06)** | **P1** |

## 5. Read-only

| Aksi | Endpoint / UI | Reversal |
| --- | --- | --- |
| Lihat laporan, detail shift/transaksi, riwayat | Halaman `(app)` | Tidak perlu |
| Ekspor CSV laporan | `GET /api/admin/reports/export` | Tidak perlu |
| Cetak struk / ringkasan | `PrintButton` | Tidak perlu |

## Yang perlu dibuat (urutan usulan)

1. ~~**Reopen/koreksi shift tutup (P1).**~~ **Selesai (R03).**
2. ~~**Void transaksi penjualan (P1).**~~ **Selesai (R02)** — status `COMPLETED/VOID`, `sold_qty` dipulihkan, laporan/CSV mengabaikan VOID, dan shift tutup harus dibuka kembali dulu (R03).
3. ~~**Batalkan keputusan review (P1).**~~ **Selesai (R04, R05, R06)** — pengeluaran, QRIS, dan setoran bisa dibuka kembali oleh admin dengan alasan wajib dan jejak audit.
4. ~~**Koreksi pengeluaran (P2).**~~ **Selesai (R07)** — pembatalan `PENDING` + catat ulang.
5. ~~**Batalkan shift salah buka (P2).**~~ **Selesai (R08)** — status `CANCELLED` hanya untuk shift kosong.
6. ~~**Audit log (P3).**~~ **Selesai (R01)** dan dipakai semua reversal R02–R08.

Pola yang disarankan: jangan hard-delete dan jangan menimpa data finansial. Gunakan status pembatalan + catatan alasan + referensi ke data asli (`reversed_from_id`), lalu hitung ulang laporan dari status tersebut. Semua reversal sebaiknya khusus `ADMIN`, alasan wajib, dan tidak menghapus jejak aksi awal.

## 6. Verifikasi akhir R09–R10

- UI: `ReversalDialog` dipakai R02–R08 (termasuk pembatalan pengeluaran staff di POS/tutup shift); `ReversalBadge` dipakai di daftar dan detail.
- Guard: tombol koreksi hanya untuk admin, kecuali pembatalan pengeluaran `PENDING` milik staff sendiri. Tombol yang bergantung pada setoran disembunyikan setelah setoran `VERIFIED`.
- Test: `tests/reversal-invariants.test.ts` memeriksa laporan/CSV mengabaikan `VOID`/`CANCELLED`, kewajiban setor tetap konsisten setelah kombinasi void + reopen shift + reopen setoran + reopen review, dan setiap reversal menulis tepat satu audit log.
- Perintah yang dijalankan: `pnpm typecheck`, `pnpm lint`, `pnpm build`, dan seluruh test `tests/*.test.ts`.
