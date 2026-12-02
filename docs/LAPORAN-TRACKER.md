# Tracker Kelengkapan Laporan

Terakhir diperbarui: 2 Desember 2026.

Dokumen ini memantau pekerjaan kelengkapan fitur laporan admin (`/admin/laporan`). Ringkasannya ada di [`ROADMAP.md`](ROADMAP.md) bagian *Kelengkapan laporan*. Perbarui kolom **Status** di tabel ringkasan dan isi **Log progres** setiap ada tugas yang dimulai atau selesai.

Status: `Belum` · `Dikerjakan` · `Review` · `Selesai` · `Ditunda`

## Ringkasan

| ID | Tugas | Tahap | Prioritas | Status | Catatan |
| --- | --- | --- | --- | --- | --- |
| L01 | Produk terjual dikelompokkan per ID produk | 1 | Tinggi | Selesai | Bug |
| L02 | Cabang tanpa penjualan tetap tampil, plus metrik per shift | 1 | Tinggi | Selesai | |
| L03 | Keterangan dasar tanggal di ikhtisar | 1 | Rendah | Selesai | |
| L04 | Filter dan urutan tambahan di riwayat shift | 1 | Sedang | Selesai | |
| L05 | Perbandingan dengan periode sebelumnya | 1 | Sedang | Selesai | |
| L06 | Laporan *Stok & sisa* | 2 | Tinggi | Selesai | Data dari `shift_stock` |
| L07 | Laporan *Kinerja staff* | 2 | Tinggi | Selesai | |
| L08 | Laporan *Kas & setoran* | 2 | Tinggi | Selesai | Lanjut di L13 |
| L09 | Laporan *Rekap bulanan* | 2 | Sedang | Selesai | Di luar batas 92 hari |
| L10 | Pola jam ramai dan hari dalam seminggu | 2 | Rendah | Selesai | |
| L11 | Kategori pengeluaran | 3 | Sedang | Selesai | Bersama F01 |
| L12 | Referensi QRIS dan rekonsiliasi | 3 | Sedang | Selesai | Bersama F03 |
| L13 | Setoran aktual vs kas wajib setor | 3 | Sedang | Selesai | Bersama F04 |
| L14 | Index tambahan untuk filter laporan | Optimasi | Rendah | Selesai | |
| L15 | Foto bukti pengeluaran dan QRIS | 3 | Sedang | Ditunda | Butuh penyimpanan file |
| L16 | Batas nominal dan notifikasi pengeluaran berulang | 3 | Rendah | Selesai | Sisa F01 |

## Kondisi awal (hasil review)

| Laporan | Penilaian | Temuan |
| --- | --- | --- |
| Ikhtisar | Cukup | Belum ada perbandingan periode. Shift memakai tanggal buka, omzet memakai waktu transaksi, dan ini belum dijelaskan. |
| Tren omzet | Cukup | Belum ada pola per jam atau per hari dalam seminggu. |
| Performa cabang | Perlu dilengkapi | Cabang tanpa penjualan tidak muncul. Belum ada jumlah shift, rata-rata per shift, dan selisih kas. |
| Riwayat shift | Cukup | Belum ada filter status atau "hanya ada selisih". Kolom pengeluaran belum bisa diurutkan. |
| Pembayaran | Terbatas | QRIS tanpa nomor referensi. Belum ada angka kas wajib setor. |
| Pengeluaran | Terbatas | Keterangan teks bebas, tidak bisa direkap per jenis. |
| Produk terjual | Ada bug | Dikelompokkan per nama, jadi produk yang diganti namanya terpecah. Belum ada stok dan persentase laku. |
| Transaksi | Cukup | Tidak ada temuan. |

## Tahap 1 — Perbaikan laporan yang ada

### L01. Produk terjual dikelompokkan per ID produk

- **Masalah:** `getReportProducts` dan `getTopProducts` mengelompokkan per `transaction_items.product_name`. Kalau admin mengganti nama produk, penjualannya terpecah jadi dua baris. `getRowKey` di halaman produk juga memakai nama.
- **Lokasi:** `src/queries/reports.ts` (`getReportProducts`), `src/queries/sales.ts` (`getTopProducts`), `src/app/(app)/admin/laporan/produk/page.tsx`.
- **Rencana:** kelompokkan per `transaction_items.product_id` dan tampilkan nama terbaru dari tabel `products`. Kalau `product_id` kosong (produk dihapus), pakai nama snapshot sebagai cadangan. Ekspor CSV `produk` ikut menyesuaikan.
- **Selesai jika:** produk yang diganti namanya tampil sebagai satu baris dengan nama terbaru, dan totalnya sama dengan sebelum diganti.

### L02. Cabang tanpa penjualan tetap tampil

- **Masalah:** `getBranchSales` berangkat dari tabel transaksi, jadi cabang tanpa penjualan pada periode itu tidak muncul.
- **Lokasi:** `src/queries/sales.ts` (`getBranchSales`), `src/services/reports.ts` (`getBranchReport`, `mergeBranchExpenses`), `src/app/(app)/admin/laporan/cabang/page.tsx`.
- **Rencana:** mulai dari daftar cabang aktif (sesuai filter cabang), lalu gabungkan omzet dan pengeluaran. Tambah kolom jumlah shift, rata-rata omzet per shift, dan total selisih kas.
- **Selesai jika:** cabang aktif tanpa transaksi tampil dengan omzet Rp 0 dan bisa diurutkan, dan kolom baru ikut ke ekspor CSV `cabang`.

### L03. Keterangan dasar tanggal di ikhtisar

- **Masalah:** di ikhtisar, kartu *Selisih kas* dan *Riwayat shift* memakai tanggal buka shift, sedangkan omzet dan pengeluaran memakai waktu pencatatan. Shift yang melewati tengah malam bisa membuat angka terlihat tidak cocok.
- **Lokasi:** `src/app/(app)/admin/laporan/page.tsx`.
- **Selesai jika:** setiap kartu atau bagian yang memakai tanggal buka shift punya keterangan singkat.

### L04. Filter dan urutan tambahan di riwayat shift

- **Lokasi:** `src/queries/reports.ts` (`listReportShifts`, `REPORT_SHIFT_SORT_KEYS`), `src/app/(app)/admin/laporan/shift/page.tsx`.
- **Rencana:** filter status (`semua`/`aktif`/`selesai`) dan "hanya yang ada selisih kas" lewat query string, mengikuti pola tab metode di halaman transaksi. Kolom pengeluaran bisa diurutkan.
- **Selesai jika:** filter ikut terbawa saat ganti halaman, dan ekspor CSV `shift` mengikuti filter yang aktif.

### L05. Perbandingan dengan periode sebelumnya

- **Lokasi:** `src/services/reports.ts` (`getReportData`), `src/app/(app)/admin/laporan/page.tsx`, dan kartu ringkasan di halaman *Tren omzet*.
- **Rencana:** hitung metrik yang sama untuk periode sebelumnya dengan panjang yang sama (misalnya 7 hari sebelumnya), lalu tampilkan selisih persen di kartu omzet, transaksi, pengeluaran, dan hasil bersih.
- **Selesai jika:** setiap kartu menampilkan naik/turun beserta persentasenya, dan tampil "—" kalau periode sebelumnya kosong.

## Tahap 2 — Laporan baru dari data yang sudah ada

Setiap laporan baru memakai kerangka `ReportDetailPage` (`src/components/report-page.tsx`) dan `DataTable`, ditambahkan ke sub-menu *Laporan penjualan* di `src/lib/navigation.ts`, dan punya jenis ekspor CSV sendiri di `REPORT_EXPORT_TYPES` (`src/services/reports.ts`).

### L06. Laporan *Stok & sisa* (`/admin/laporan/stok`)

- **Tujuan:** tahu produk mana yang kebanyakan atau kekurangan stok per cabang, dan mendeteksi sisa yang tidak wajar.
- **Sumber data:** `shift_stock` (`opening_stock`, `sold_qty`, `unit_price`) digabung dengan `shifts` (cabang, staff, tanggal buka).
- **Isi:** per produk, dan bisa dipecah per cabang: stok awal, terjual, sisa, persentase laku, nilai sisa (sisa × harga), dan jumlah shift yang habis terjual.
- **Catatan:** sisa di sini adalah sisa tercatat (stok awal − terjual), bukan hasil hitung fisik. Hitung fisik baru ada setelah F04 (L13).
- **Selesai jika:** angka total terjual sama dengan laporan *Produk terjual* untuk periode dan filter yang sama.

### L07. Laporan *Kinerja staff* (`/admin/laporan/staff`)

- **Tujuan:** membandingkan staff dan memantau pola selisih kas.
- **Sumber data:** `shifts`, `transactions`, `shift_expenses`.
- **Isi:** per staff: jumlah shift, omzet, rata-rata omzet per shift, transaksi, pengeluaran, total selisih kas (kurang dan lebih dipisah), dan jumlah shift dengan selisih tidak nol. Klik baris membuka *Riwayat shift* dengan filter staff tersebut.
- **Selesai jika:** jumlah omzet semua staff sama dengan total omzet di ikhtisar.

### L08. Laporan *Kas & setoran* (`/admin/laporan/kas`)

- **Tujuan:** satu tempat untuk rekonsiliasi kas per shift.
- **Isi:** per shift: modal awal, penjualan tunai, pengeluaran, kas seharusnya, kas dihitung, dan selisih. Ada ringkasan per hari dan per cabang. Logika kas seharusnya memakai `calculateExpectedCash` (`src/lib/shift-cash.ts`) supaya sama dengan halaman tutup shift.
- **Lanjutan:** kolom setoran aktual dan status verifikasi ditambahkan di L13.
- **Selesai jika:** kas seharusnya untuk shift yang sudah ditutup sama dengan `shifts.expected_cash`.

### L09. Laporan *Rekap bulanan* (`/admin/laporan/bulanan`)

- **Masalah:** rentang laporan dibatasi 92 hari (`MAX_REPORT_DAYS`), jadi pemilik tidak bisa melihat tren tahunan.
- **Rencana:** halaman dengan filter tahun (bukan rentang tanggal), agregasi per bulan di database: omzet, tunai, QRIS, transaksi, pengeluaran, hasil bersih, jumlah shift. Ada perbandingan dengan bulan yang sama tahun lalu.
- **Selesai jika:** query tetap ringan untuk data satu tahun penuh (agregasi `GROUP BY` bulan, tanpa memuat baris transaksi).

### L10. Pola jam ramai dan hari dalam seminggu

- **Lokasi:** bagian baru di halaman *Tren omzet*.
- **Isi:** omzet dan jumlah transaksi per jam (zona Asia/Jakarta) dan per hari dalam seminggu, untuk periode dan filter yang aktif.
- **Selesai jika:** jumlah semua jam sama dengan total omzet periode tersebut.

## Tahap 3 — Butuh perubahan skema

Dikerjakan bersama Fase 1 di [`ROADMAP.md`](ROADMAP.md) karena alur inputnya ikut berubah.

Keputusan (1 Des 2026): dikerjakan bertahap mulai L11 + F01; kategori pengeluaran disimpan di tabel yang dikelola admin; nomor referensi QRIS opsional (laporan menandai yang kosong); foto bukti ditunda (L15).

### L11. Kategori pengeluaran

- **Rencana:** kolom kategori di `shift_expenses` (daftar tetap atau tabel kategori), dipilih staff saat mencatat pengeluaran. Laporan *Pengeluaran* mendapat rekap per kategori.
- **Terkait:** F01 (persetujuan pengeluaran). Laporan sebaiknya bisa memisahkan pengeluaran yang disetujui dan yang masih pending.
- **Dikerjakan:** tabel `expense_categories` (menu *Data master › Kategori pengeluaran*), `shift_expenses.category_id` wajib untuk pengeluaran baru, dan status `PENDING/APPROVED/REJECTED` (menu *Persetujuan › Pengeluaran*). Migrasi `0005_expense_approval.sql` menandai pengeluaran lama sebagai APPROVED dan mengisi 6 kategori awal.
- **Aturan kas:** kas di laci (kas seharusnya saat tutup shift) = modal + tunai − pengeluaran yang tidak ditolak. Kewajiban setor final = modal + tunai − pengeluaran yang disetujui; pengeluaran yang ditolak (juga setelah tutup shift) menjadi kekurangan setor. *Kas & setoran* menampilkan kolom *Selisih final*. Total di semua laporan tidak menghitung pengeluaran yang ditolak.

### L12. Referensi QRIS dan rekonsiliasi

- **Rencana:** nomor referensi untuk transaksi QRIS (opsional saat kasir input, ditandai bila kosong). Laporan *Pembayaran* menampilkan transaksi QRIS tanpa referensi dan menyediakan ekspor untuk dicocokkan dengan mutasi rekening.
- **Terkait:** F03.
- **Dikerjakan:** kolom `qris_reference`, `qris_status` (`PENDING/VERIFIED/DISPUTED`), `qris_reviewed_by_id`, `qris_reviewed_at`, dan `qris_review_note` di `transactions` (migrasi `0006_qris_reconciliation.sql`). Kasir dapat mengisi RRN/referensi saat bayar QRIS. Admin mencocokkan mutasi di *Persetujuan › Rekonsiliasi QRIS* atau detail transaksi (`PATCH /api/admin/transactions/[id]/qris`); QRIS yang ditandai `DISPUTED` menambah kewajiban setor final staff. Laporan *Pembayaran* menampilkan ringkasan rekonsiliasi, filter tanpa referensi, dan ekspor CSV `qris`.

### L15. Foto bukti pengeluaran dan QRIS

- **Ditunda:** butuh penyimpanan file (mis. Supabase Storage/S3) yang belum ada di proyek.

### L16. Batas nominal dan notifikasi pengeluaran berulang

- **Rencana:** sisa perbaikan F01 dari audit, mis. pengeluaran di atas batas tertentu ditandai khusus atau butuh alasan tambahan, dan peringatan untuk pola pengeluaran berulang menjelang tutup shift.
- **Dikerjakan:** kolom `max_amount` di `expense_categories` (dikelola admin di *Data master › Kategori pengeluaran*, cadangan bawaan Rp 50.000) serta `is_above_limit` dan `limit_reason` di `shift_expenses` (migrasi `0008_expense_limits_and_alerts.sql`). Pengeluaran di atas batas wajar wajib disertai alasan tambahan saat dicatat staff. Sistem menandai anomali di antrian persetujuan & laporan *Pengeluaran* (filter *Perlu perhatian* `anomali=1` + CSV): di atas batas nominal, berulang dalam satu shift (≥3×), dan dicatat dalam 30 menit menjelang tutup shift.

### L13. Setoran aktual vs kas wajib setor

- **Rencana:** input setoran dan hitung stok fisik saat tutup shift, lalu verifikasi oleh admin. Laporan *Kas & setoran* (L08) dan *Stok & sisa* (L06) menampilkan selisih antara catatan dan fisik.
- **Terkait:** F04.
- **Dikerjakan:** kolom `physical_stock` di `shift_stock` serta `actual_settlement`, `settlement_status` (`PENDING/VERIFIED`), `settled_by_id`, `settled_at`, dan `settlement_note` di `shifts` (migrasi `0007_shift_settlement.sql`). Saat tutup shift, staff menghitung sisa stok fisik semua produk (tombol salin hitungan kas sistem juga dihapus sesuai AUDIT F04). Admin memverifikasi uang setoran aktual di *Persetujuan › Setoran shift* atau detail shift (`PATCH /api/admin/shifts/[id]/settlement`) setelah semua pengeluaran & QRIS shift selesai diperiksa. Laporan *Kas & setoran* menampilkan setoran aktual vs kewajiban setor final, dan *Stok & sisa* menampilkan fisik & selisih barang (ikut ke CSV).

## Optimasi

### L14. Index tambahan untuk filter laporan

- **Rencana:** index `transactions (staff_id, created_at)` untuk filter per staff, dan `shift_expenses (created_at)` untuk laporan pengeluaran per periode. Buat lewat migrasi Drizzle.
- **Kapan:** saat data transaksi mulai besar, atau bersamaan dengan L07 yang banyak memfilter per staff.

## Log progres

| Tanggal | ID | Perubahan |
| --- | --- | --- |
| 1 Des 2026 | — | Tracker dibuat dari hasil review fitur laporan. |
| 1 Des 2026 | L01 | Produk terjual dan produk teratas dikelompokkan per `product_id` (cadangan: nama snapshot huruf kecil bila produk dihapus), nama & kategori dari `products`. Kunci baris memakai `productKey`. |
| 1 Des 2026 | L02 | Laporan cabang berangkat dari cabang aktif (atau cabang terfilter); saat filter staff aktif hanya cabang yang punya data. Kolom baru: jumlah shift, rata-rata omzet per shift, selisih kas (dasar tanggal buka shift), ikut ke CSV `cabang`. |
| 1 Des 2026 | L03 | Kartu *Selisih kas* di ikhtisar diberi keterangan "per tanggal buka shift" (bagian *Riwayat shift* sudah punya). |
| 1 Des 2026 | L04 | Riwayat shift: tab status (`status=aktif\|selesai`), tombol "Ada selisih" (`selisih=1`), kolom pengeluaran bisa diurutkan. Filter ikut ke ekspor CSV `shift`. |
| 1 Des 2026 | L05 | Perbandingan dengan periode sebelumnya (panjang sama) di kartu omzet, transaksi, pengeluaran, hasil bersih (ikhtisar) dan omzet, hasil bersih (*Tren omzet*). Komponen `PeriodChange`. |
| 1 Des 2026 | L01–L05 | Status *Review*: typecheck & lint lolos, belum dicoba di browser karena database lokal (Docker) tidak berjalan. |
| 1 Des 2026 | L06 | Halaman `/admin/laporan/stok`: stok awal, terjual, sisa tercatat, % laku, nilai sisa, shift habis; tampilan per produk atau per cabang (`per=cabang`). Dikelompokkan per `product_id` seperti L01. Dasar tanggal buka shift, jadi total terjual bisa beda dengan *Produk terjual* untuk shift yang melewati batas periode. CSV `stok`. |
| 1 Des 2026 | L07 | Halaman `/admin/laporan/staff`: shift, omzet (waktu transaksi, totalnya sama dengan ikhtisar), rata-rata per shift, transaksi, pengeluaran, selisih kas kurang/lebih, shift dengan selisih. Klik baris membuka riwayat shift staff itu. CSV `staff`. |
| 1 Des 2026 | L08 | Halaman `/admin/laporan/kas` dengan tampilan per shift (paginasi di DB), per hari, dan per cabang (`lihat=`). Kas seharusnya memakai `calculateExpectedCash`; bila beda dengan `shifts.expected_cash` diberi tanda. Ringkasan hari/cabang hanya shift selesai. CSV `kas`. |
| 1 Des 2026 | L09 | Halaman `/admin/laporan/bulanan` dengan filter tahun (`tahun=`), agregasi `GROUP BY` bulan untuk tahun terpilih dan tahun lalu (3 query). Perbandingan kartu memakai bulan yang sudah berjalan saja. CSV `bulanan`. |
| 1 Des 2026 | L10 | Bagian *Jam ramai* (24 jam) dan *Hari dalam seminggu* (rata-rata per hari) di halaman *Tren omzet*. |
| 1 Des 2026 | L14 | Index `transactions (staff_id, created_at)` dan `shift_expenses (created_at)`, migrasi `drizzle/0004_report_indexes.sql` (belum dijalankan). |
| 1 Des 2026 | L06–L10, L14 | Status *Review*: typecheck & lint lolos, SQL diperiksa dari hasil generate; belum dicoba di browser/DB. |
| 1 Des 2026 | L11 | Kategori pengeluaran (tabel + halaman master) dan persetujuan pengeluaran F01 (halaman *Persetujuan › Pengeluaran*, PATCH `/api/admin/expenses/[id]`, keputusan final, tolak wajib alasan). Laporan *Pengeluaran*: rekap per kategori, filter status/kategori, kolom status, CSV ikut filter. *Kas & setoran*: kolom selisih final. Staff: pilih kategori, lihat status, peringatan pending saat tutup shift. Banner antrian di dashboard admin. Migrasi `0005_expense_approval.sql` (belum dijalankan). |
| 1 Des 2026 | L11 | `tests/shift-expenses.test.ts` diperbarui (kategori wajib, alur setujui/tolak, tolak setelah tutup). Bagian unit lolos; bagian integrasi butuh DB + `pnpm dev`, belum dijalankan. |
| 1 Des 2026 | L01–L11, L14 | Diverifikasi di DB lokal (migrasi 0004–0005 + seed): produk diganti nama tetap satu baris dengan total sama (L01); omzet per cabang dan per staff = ikhtisar (L02, L07); terjual di *Stok & sisa* = *Produk terjual* (L06); kas seharusnya = `shifts.expected_cash` untuk semua shift tutup (L08); total per jam dan per hari = omzet (L10); semua halaman laporan, persetujuan, kategori, POS, dan tutup shift ter-render 200; semua ekspor CSV jalan. `tests/*.test.ts` lolos 3/3. Status → *Selesai*. |
| 1 Des 2026 | — | Perbaikan ikutan: test membuat JWT tanpa klaim `ver` sejak T06 sehingga selalu 401 (sekarang `ver: 0`); seed ikut mengosongkan `expense_categories` lewat `TRUNCATE users CASCADE`, sekarang kategori awal diisi ulang plus 2 contoh pengeluaran pending di shift aktif. |
| 2 Des 2026 | L12 | Referensi QRIS & rekonsiliasi F03: input referensi opsional di POS, status `PENDING/VERIFIED/DISPUTED`, halaman *Persetujuan › Rekonsiliasi QRIS*, endpoint `PATCH /api/admin/transactions/[id]/qris`, kewajiban setor final memperhitungkan QRIS bermasalah, ringkasan + filter tanpa referensi + ekspor CSV `qris` di laporan *Pembayaran*, migrasi `0006_qris_reconciliation.sql`. |
| 2 Des 2026 | L13 | Serah-terima stok fisik & verifikasi setoran F04: hitung stok fisik tiap produk saat tutup shift, status setoran `PENDING/VERIFIED`, halaman *Persetujuan › Setoran shift*, endpoint `PATCH /api/admin/shifts/[id]/settlement` (wajib catatan bila selisih, ditahan selama masih ada pengeluaran/QRIS pending), kolom setoran aktual di *Kas & setoran* dan selisih fisik di *Stok & sisa* + CSV, migrasi `0007_shift_settlement.sql`. |
| 2 Des 2026 | L16 | Batas nominal wajar per kategori pengeluaran (`expense_categories.max_amount`), alasan tambahan wajib bila di atas batas (`is_above_limit`, `limit_reason`), deteksi & penanda pengeluaran berulang (≥3× per shift) serta menjelang tutup shift (≤30 menit), filter *Perlu perhatian* (`anomali=1`) di laporan *Pengeluaran* + CSV, migrasi `0008_expense_limits_and_alerts.sql`. |
