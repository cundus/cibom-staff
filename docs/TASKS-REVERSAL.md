# Task List — Reversal & Koreksi Aksi

Turunan dari [`REVERSAL-AUDIT.md`](REVERSAL-AUDIT.md). Status: `[ ]` belum, `[~]` dikerjakan, `[x]` selesai.

## Aturan global (berlaku untuk semua task)

1. Reversal finansial hanya untuk `ADMIN`; staff hanya boleh membatalkan aksinya sendiri yang belum direview.
2. Alasan wajib (min. 10 karakter) dan tersimpan bersama aktor + waktu.
3. Tidak ada hard-delete untuk data finansial; gunakan status pembatalan/koreksi.
4. Guard idempoten: reversal kedua pada data yang sama → `409`, bukan sukses diam-diam.
5. Laporan, ekspor CSV, dan kewajiban setor harus mengecualikan data yang dibatalkan secara konsisten (tidak double-count).
6. Semua reversal menulis audit log dengan nilai sebelum/sesudah.
7. Koreksi saat shift `CLOSED` wajib lewat reopen shift (R03). Koreksi setelah setoran `VERIFIED` wajib lewat reopen setoran (R06).

## Ringkasan status

| ID | Task | Prioritas | Estimasi | Tergantung | Status |
| --- | --- | --- | --- | --- | --- |
| R01 | Audit log & guard reversal | P1 | L | — | [ ] |
| R02 | Void transaksi penjualan | P1 | L | R01, R03 | [ ] |
| R03 | Reopen & koreksi shift tutup | P1 | L | R01 | [ ] |
| R04 | Reopen keputusan pengeluaran | P1 | M | R01, R03/R06 | [ ] |
| R05 | Reopen keputusan QRIS | P1 | M | R01, R03/R06 | [ ] |
| R06 | Reopen verifikasi setoran | P1 | M | R01 | [ ] |
| R07 | Batalkan/koreksi pengeluaran `PENDING` | P2 | M | R01, R03 | [ ] |
| R08 | Batalkan shift salah buka | P2 | S | R01 | [ ] |
| R09 | UI reversal bersama & penanda status | P1 | M | R02–R08 | [ ] |
| R10 | Test regresi & dokumentasi | P1 | M | R02–R09 | [ ] |

Urutan eksekusi yang disarankan: **R01 → R03 → R06 → R02 → R04 → R05 → R07 → R08 → R09 → R10**.

---

## R01 — Audit log & guard reversal

- [ ] Tabel `audit_logs`: `id`, `actor_id`, `action`, `entity_type`, `entity_id`, `before` (jsonb), `after` (jsonb), `reason`, `created_at`, index `(entity_type, entity_id, created_at)`.
- [ ] Service `recordAudit(tx, input)` yang dipanggil di dalam transaksi DB yang sama dengan mutasi.
- [ ] Helper `assertAdmin`, `requireReason(min = 10)`, dan guard `alreadyReversed()` untuk dipakai semua service reversal.
- [ ] Halaman admin baca-only `/admin/audit` (filter aktor/entity/tanggal) — boleh menyusul, tapi skema + penulisan log wajib selesai di task ini.
- [ ] Test: log tertulis saat review pengeluaran; rollback mutasi ikut membatalkan log.
- [ ] **Selesai bila:** semua reversal berikutnya punya tempat mencatat jejak dan tidak ada perubahan data tanpa aktor/waktu.

## R02 — Void transaksi penjualan

- [ ] Enum `transaction_status` (`COMPLETED`, `VOID`) + kolom `voided_at`, `voided_by_id`, `void_reason`, `reversed_from_id` bila perlu; migrasi + snapshot.
- [ ] `createSale` menulis `COMPLETED`; semua query penjualan (`getShiftTotals`, laporan, CSV, dashboard) memakai helper `countedTransaction` agar `VOID` tidak dihitung.
- [ ] Service `voidSale(id, adminId, reason)`:
  - [ ] hanya transaksi pada shift `OPEN`; bila shift `CLOSED`, arahkan ke R03;
  - [ ] pulihkan `shift_stock.sold_qty` (guard tidak minus);
  - [ ] hitung ulang total shift/kewajiban setor;
  - [ ] simpan status `VOID` + alasan + audit log.
- [ ] UI: tombol **Batalkan transaksi** di detail transaksi (admin), modal alasan + konfirmasi nominal; badge `Dibatalkan` di daftar/detail/struk.
- [ ] Test: void mengembalikan stok, total & kewajiban turun, void kedua `409`, non-admin `403`, transaksi `VOID` tidak muncul di CSV/laporan.
- [ ] **Selesai bila:** salah input produk/jumlah/pembayaran bisa dikoreksi tanpa mengubah data lama dan laporan langsung konsisten.

## R03 — Reopen & koreksi shift tutup

- [ ] Status shift tambah `REOPENED` (atau `CLOSED → OPEN` dengan jejak reopen) + `reopened_at`, `reopened_by_id`, `reopen_reason`.
- [ ] Service `reopenShift(shiftId, adminId, reason)`:
  - [ ] hanya untuk shift `CLOSED` yang setorannya belum `VERIFIED`;
  - [ ] tolak bila staff pemilik shift masih punya shift `OPEN` lain (partial unique index);
  - [ ] buka kembali kunci shift, izinkan transaksi/pengeluaran/koreksi;
  - [ ] jangan hapus snapshot lama; simpan di audit log.
- [ ] Saat ditutup ulang: hitung ulang `expected_cash`, `cash_difference`, total penjualan, dan stok fisik; guard closing ganda.
- [ ] Koreksi `closing_cash` dan `physical_stock` hanya lewat alur reopen → tutup ulang (bukan edit langsung).
- [ ] UI: tombol **Buka kembali shift** (admin) dengan alasan; peringatan bahwa shift bisa menerima transaksi lagi.
- [ ] Test: reopen menolak shift `VERIFIED`, closing ulang memperbarui snapshot, transaksi baru setelah reopen ikut terhitung, reopen ganda `409`.
- [ ] **Selesai bila:** salah ketik uang fisik/stok fisik bisa diperbaiki tanpa merusak histori.

## R04 — Reopen keputusan pengeluaran

- [ ] Service `reopenExpenseReview(id, adminId, reason)`:
  - [ ] `APPROVED/REJECTED → PENDING`, bersihkan `reviewed_at/by/note` (nilai lama masuk audit log);
  - [ ] hitung ulang kewajiban setor;
  - [ ] tolak bila setoran sudah `VERIFIED` (harus R06 dulu); shift `CLOSED` tetap boleh karena kewajiban final dihitung ulang dari status review.
- [ ] UI: tombol **Buka kembali keputusan** di antrian persetujuan dan detail pengeluaran; modal alasan.
- [ ] Test: approve → reopen → reject berhasil; reopen kedua `409`; setelah reopen, persetujuan setoran tertahan sampai direview lagi.
- [ ] **Selesai bila:** salah setujui/tolak tidak lagi permanen dan laporan mengikuti keputusan terbaru.

## R05 — Reopen keputusan QRIS

- [ ] Service `reopenQrisReview(id, adminId, reason)`:
  - [ ] `VERIFIED/DISPUTED → PENDING`, bersihkan `qris_reviewed_at/by/note`;
  - [ ] nominal `DISPUTED` otomatis keluar dari kewajiban setor setelah reopen;
  - [ ] tolak bila setoran sudah `VERIFIED` (R06 dulu).
- [ ] Referensi QRIS tetap bisa diperbaiki selama `PENDING` (perilaku sekarang dipertahankan).
- [ ] UI: tombol **Buka kembali rekonsiliasi** di halaman QRIS dan detail transaksi.
- [ ] Test: disputed → reopen → verified; kewajiban setor berubah sesuai; reopen kedua `409`; audit log menyimpan keputusan lama.
- [ ] **Selesai bila:** salah cocokkan mutasi bisa dikoreksi tanpa mengubah transaksi penjualannya.

## R06 — Reopen verifikasi setoran

- [ ] Status setoran tambah `REOPENED` (atau `VERIFIED → PENDING` dengan jejak) + `settlement_reopened_at/by/reason`.
- [ ] Service `reopenSettlement(shiftId, adminId, reason)`:
  - [ ] hanya dari `VERIFIED`;
  - [ ] pertahankan nilai setoran lama di audit log, jangan timpa tanpa jejak; pastikan perubahan status memenuhi check constraint setoran (`VERIFIED` = `settled_at` + `actual_settlement` terisi);
  - [ ] setelah reopen, shift kembali masuk antrian *Setoran shift* dan kewajiban final dihitung ulang.
- [ ] UI: tombol **Buka kembali setoran** di halaman setoran; badge `Dibuka kembali`.
- [ ] Test: reopen memunculkan kembali antrian; verifikasi ulang dengan nominal baru berhasil; reopen ganda `409`; laporan kas konsisten.
- [ ] **Selesai bila:** kesalahan nominal setoran bisa diperbaiki dan tetap terlacak.

## R07 — Batalkan/koreksi pengeluaran `PENDING`

- [ ] Tambah status `CANCELLED` pada `expense_status` + `cancelled_at/by/reason` (atau kolom koreksi `edited_at/by/reason`).
- [ ] Staff boleh membatalkan pengeluarannya sendiri selama masih `PENDING` dan shift `OPEN`; admin boleh membatalkan milik siapa pun.
- [ ] Opsi koreksi admin: ubah nominal/kategori/keterangan dengan alasan, atau batalkan lalu minta staff catat ulang.
- [ ] Semua agregat (`countedExpense`, laporan, CSV, kewajiban setor) mengecualikan `CANCELLED`.
- [ ] UI: tombol **Batalkan** di daftar pengeluaran shift; badge `Dibatalkan`; modal alasan.
- [ ] Test: cancel mengembalikan kas laci & kewajiban, cancel setelah direview `409`, cancel pengeluaran staff lain oleh staff `403`.
- [ ] **Selesai bila:** typo pengeluaran bisa diperbaiki tanpa memaksa admin menolak dan tanpa menyisakan record yang menyesatkan.

## R08 — Batalkan shift salah buka

- [ ] Status shift tambah `CANCELLED` + `cancelled_at/by/reason`; shift `CANCELLED` tidak masuk laporan, riwayat, atau antrian setoran.
- [ ] Syarat: belum ada transaksi, pengeluaran, atau perubahan stok; jika sudah ada, arahkan ke alur close/reopen.
- [ ] Service `cancelShift(shiftId, adminId, reason)`; abaikan `shift_stock` (boleh dihapus karena bukan data finansial, tetapi shift tetap tersimpan sebagai `CANCELLED`), lepaskan partial unique index shift `OPEN`.
- [ ] UI: tombol **Batalkan shift** di detail shift dengan konfirmasi ketat.
- [ ] Test: cancel menghapus shift dari daftar berjalan dan laporan; cancel setelah ada transaksi `409`; staff tidak bisa membatalkan shift staff lain.
- [ ] **Selesai bila:** salah pilih cabang/modal/stok tidak perlu ditutup dengan angka palsu.

## R09 — UI reversal bersama & penanda status

- [ ] Komponen `ReversalDialog` (alasan wajib, ringkasan dampak nominal, konfirmasi) dipakai R02–R08.
- [ ] Badge status konsisten: `Dibatalkan`, `Dibuka kembali`, `Menunggu review ulang` di daftar/detail/laporan.
- [ ] Pastikan tombol reversal tidak muncul untuk role staff (kecuali R07 milik sendiri) dan untuk data yang sudah final.
- [ ] Empty/error state jelas saat reversal ditolak (`403/409`) dengan pesan yang bisa ditindaklanjuti.

## R10 — Test regresi & dokumentasi

- [ ] Test integrasi per task (service + route + halaman) memakai pola `tests/*.test.ts` yang ada.
- [ ] Test invariant lintas fitur:
  - [ ] total laporan = penjualan `COMPLETED` − pengeluaran `APPROVED` (bukan `CANCELLED`/`REJECTED`);
  - [ ] kewajiban setor final konsisten setelah kombinasi void/reopen;
  - [ ] tidak ada data `VOID`/`CANCELLED` yang ikut CSV;
  - [ ] setiap reversal menghasilkan tepat satu audit log.
- [ ] Perbarui `docs/REVERSAL-AUDIT.md` (status per aksi) dan catat keputusan desain di `docs/TECH-FIXES.md` bila ada perubahan alur.
- [ ] Jalankan `pnpm typecheck`, `pnpm lint`, `pnpm build`, dan seluruh test.
- [ ] **Selesai bila:** semua task di atas tercentang dan tidak ada regresi pada fitur L11–L16.
