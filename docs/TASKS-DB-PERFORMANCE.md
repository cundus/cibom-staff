# Task List Performa Database

Terakhir diperbarui: 24 Desember 2026.

Daftar tugas hasil audit jumlah query (commit `8948f7c`). Pemicunya: ribuan request ke database padahal hanya ada ±20 pengguna bersamaan.

Penyebab utamanya adalah polling layar kasir. Setiap 60 detik (jaga sendiri) atau 20 detik (jaga berdua), halaman POS dimuat ulang penuh dengan ±14 query, di luar auth.

| Kondisi | Per kasir | 20 kasir | Per jam |
| --- | --- | --- | --- |
| Jaga sendiri (60 detik) | ±15 query/menit | ±300/menit | ±18.000 |
| Jaga berdua (20 detik) | ±43 query/menit | ±870/menit | ±52.000 |

Angka di dokumen ini dihitung dari kode, belum diukur di produksi. Nomor baris bisa bergeser; cari nama fungsinya jika tidak cocok.

Urutan pengerjaan: **Q00**, lalu **P1**, **P2**, **P3**.

## Persiapan

- [ ] **Q00. Ukur kondisi awal**
  - Aktifkan `pg_stat_statements` di database produksi, lalu catat `calls` per query selama satu jam sibuk.
  - Cek nilai `DB_POOL_MAX` di Vercel. Panduan VPS menyarankan 5, sedangkan default kode 15 per instance untuk host selain Prisma (`src/db/index.ts`).
  - Selesai jika: angka awal tercatat di bagian "Hasil pengukuran" di bawah.

## P1 — Quick wins

- [x] **Q01. Longgarkan polling POS** (Critical)
  - Lokasi: `src/app/(app)/shift/pos/pos-screen.tsx` (`useEffect` ± L296).
  - Lewati refresh saat `document.visibilityState` bukan `visible`, lalu refresh sekali saat tab dibuka kembali.
  - Ubah interval: jaga berdua 20 → 60 detik, jaga sendiri 60 detik → 3 menit. Refresh saat push masuk tetap ada.
  - Konsekuensi: stok teman jaga lebih lambat terlihat di layar. Penjualan melebihi stok tetap ditolak server.
  - Selesai jika: tab tersembunyi tidak mengirim request, dan kiriman restock tetap muncul lewat push atau polling.
  - Perkiraan dampak: query polling turun ±67%.
  - **Hasil:** interval 60 detik (berdua) dan 3 menit (sendiri), tab tersembunyi tidak mengirim request. Digabung dengan Q05, jadi yang dikirim berkala hanya cek penanda.

- [x] **Q02. Hapus refresh penuh setelah penjualan** (High)
  - Lokasi: `pos-screen.tsx` (± L696, `if (isShared) router.refresh()`).
  - Stok, total, dan riwayat sudah diperbarui di klien. Refresh saat konflik 409 (± L617) tetap dipertahankan.
  - Selesai jika: penjualan saat jaga berdua tidak memicu muat ulang halaman, dan angka di layar tetap benar.
  - **Hasil:** refresh setelah penjualan dihapus; refresh saat 409 tetap ada.

- [x] **Q03. Cache master data** (High)
  - Lokasi: `getActiveExpenseCategoryOptions`, `getActivePaymentMethods`, `listActiveProducts`, `listActiveBusinessUnits`, `getReportFilterOptions` di `src/queries/`.
  - Cache lintas request 5–10 menit, dan hapus cache di setiap service yang mengubah data tersebut. Baca panduan caching di `node_modules/next/dist/docs/` dulu.
  - Aman untuk kasir: harga memakai snapshot `shift_stock`, dan metode bayar divalidasi ulang di `createSale`.
  - Selesai jika: perubahan master oleh admin langsung terlihat, dan refresh POS turun dari ±14 ke ±11 query.
  - **Hasil:** `src/queries/master-cache.ts`, TTL 5 menit. Route yang mengubah master wajib memanggil `refreshMasterData()`. Perubahan langsung lewat SQL baru terlihat paling lama setelah TTL.

- [x] **Q04. Buat `getActiveShiftId`** (High)
  - Lokasi: `src/app/(app)/shift/page.tsx`, `src/app/(app)/shift/open/page.tsx`.
  - Ganti `getActiveShift` (9 query) dengan 1 query yang hanya mengembalikan id shift, karena hasilnya hanya dipakai untuk redirect.
  - Untuk `src/app/(app)/riwayat/page.tsx`, ambil nama cabang dan total omzet saja.
  - Selesai jika: masuk kasir lewat `/shift` turun dari ±23 ke ±15 query.
  - **Hasil:** `getActiveShiftId` dan `getActiveShiftSummary`.

## P2 — Perbaikan struktural

- [x] **Q05. Endpoint penanda versi shift** (Critical, lanjutan Q01)
  - Buat endpoint ringan (1 query) yang mengembalikan penanda isi shift. POS memanggil `router.refresh()` hanya bila penandanya berubah.
  - `shiftActivityKey` bisa jadi dasar, tetapi penanda harus mencakup kiriman restock dan perubahan anggota.
  - Selesai jika: polling tanpa perubahan data hanya menjalankan 1 query di luar auth. Setelah itu interval jaga berdua boleh dipercepat lagi.
  - **Hasil:** `GET /api/shifts/active/version`. Halaman dimuat ulang penuh bila penanda berubah, atau pada cek pertama setelah 15 menit agar perubahan master terbawa.

- [x] **Q06. Gabungkan agregat shift** (High)
  - Lokasi: `getShiftTotals` dan `getShiftMembers` (`src/queries/shifts.ts`), `getPendingRestocksForShift` (`src/queries/restock.ts`).
  - Satukan 3 query total menjadi 1 dengan subquery, dan gabungkan cek anggota ke query alokasi restock.
  - `getShiftTotals` juga dipakai saat tutup shift dan verifikasi setoran, jadi hasilnya harus sama persis.
  - Selesai jika: jumlah query berkurang dan test kas serta reversal tetap lolos.
  - **Hasil:** `getShiftTotals` dan `getPendingRestocksForShift` masing-masing berkurang jadi lebih sedikit query. `getShiftMembers` tidak diubah.

- [x] **Q07. Perbaiki verifikasi setoran massal** (Medium)
  - Lokasi: `verifyShiftSettlement` (`src/services/shifts.ts`), dipanggil per shift dari `src/app/api/admin/shifts/settlement/bulk/route.ts`.
  - 100 shift × 10 produk menghasilkan ±4.100 perintah SQL. Ganti insert batch retur per produk dengan insert multi-baris, dan tetap tangani `batchCode` yang bentrok.
  - Ganti pencarian `note LIKE '%[RETUR-SHIFT:…]%'` dengan kolom `source_shift_id` berindeks (migrasi baru dan isi data lama).
  - Selesai jika: jumlah perintah tidak lagi bertambah per produk, dan verifikasi ulang tidak membuat retur ganda.
  - **Hasil:** insert multi-baris dan kolom `source_shift_id` (migrasi `0046_batch_retur_shift`). Jalankan migrasi **sebelum** deploy; lihat bagian "Saat deploy".

- [ ] **Q08. Tinjau TTL cache auth** (Medium)
  - Lokasi: `src/lib/auth-cache.ts` (30 detik), `src/queries/role-permissions.ts` (60 detik).
  - Perlu keputusan: TTL 2–5 menit mengurangi query, tetapi pencabutan sesi bisa terlambat selama itu di instance Vercel lain. Alternatifnya cache bersama seperti Redis.
  - **Hasil:** belum dikerjakan, menunggu keputusan TTL.

## P3 — Lanjutan

- [x] **Q09. Ubah N+1 di aksi tulis lain menjadi batch** (Medium)
  - Review massal QRIS dan pengeluaran: 1 UPDATE per item → `WHERE id IN (...)`, dengan laporan gagal per item tetap ada.
  - `voidRawMaterialPurchase` (`src/services/raw-material-purchases.ts`): hingga 6 query per bahan.
  - `deductKitchenStockFifo`, dipanggil per produk dari `src/services/allocations.ts` dan `src/services/restock.ts`.
  - `createSale` (`src/services/sales.ts`) dan `saveStockCounts` (`src/services/shifts.ts`): 1 UPDATE per produk.
  - Selesai jika: urutan kunci baris dan validasi stok tetap sama, dan test integrasi lolos.
  - **Hasil:** semua selesai. `deductKitchenStockFifo` kini menerima semua produk sekaligus: 1 SELECT dan 1 UPDATE. `voidRawMaterialPurchase` membaca riwayat semua bahan sekaligus, jadi query tidak bertambah per bahan. Hasilnya sama dengan kode lama pada 263 kasus acak FIFO dan 288 percobaan batal nota.

- [x] **Q10. Ringankan halaman ringkasan** (Medium)
  - Lokasi: `getAdminDashboardData` dan `getStaffDashboardData` (`src/queries/dashboard.ts`), `getReportData` (`src/services/reports.ts`).
  - Turunkan omzet dan jumlah transaksi dari deret harian, lalu cache dashboard admin 30–60 detik.
  - Kondisi awal: ringkasan admin 15 query, ikhtisar laporan ±19, beranda staff ±15.
  - **Hasil:** total diturunkan dari deret harian. Dashboard sengaja tidak di-cache: `unstable_cache` bisa menampilkan angka lama setelah TTL.

- [x] **Q11. Ringankan badge navigasi** (Medium)
  - Lokasi: `getPendingNavBadges` (`src/queries/nav-badges.ts`), `src/components/use-nav-badges.ts`.
  - Bungkus dengan React `cache()` agar halaman tindak lanjut tidak menghitung dua kali, tambah cache 15–30 detik per kombinasi izin, dan perpanjang interval 60 detik.
  - **Hasil:** React `cache()` per request, request klien yang bersamaan digabung, interval 120 detik. Tanpa cache TTL agar badge tidak basi setelah persetujuan.

- [x] **Q12. Cek `router.replace()` yang diikuti `router.refresh()`** (Medium)
  - Lokasi: `open-shift-form.tsx`, `running-shift-join.tsx`, `close-shift-form.tsx`, `leave-shift-button.tsx`.
  - Dugaan: halaman tujuan dirender dua kali. Belum dipastikan; cek dulu di tab Network pada build produksi.
  - Selesai jika: terbukti ganda lalu `refresh()` dihapus, atau terbukti tidak ganda dan dicatat di sini.
  - **Hasil:** terbukti ganda (2 render halaman tujuan), tetapi `refresh()` dipertahankan. Ia juga membuang cache tombol Back; tanpanya Back bisa menampilkan status shift lama. Biayanya hanya beberapa query per shift.

## Saat deploy

1. Jalankan migrasi produksi (`pnpm db:migrate:prod`) **sebelum** kode baru aktif. Kode lama tetap jalan dengan kolom baru ini.
2. Setelah deploy, jalankan sekali lagi pengisian data. Retur yang dibuat kode lama di antara migrasi dan deploy belum punya `source_shift_id`, sehingga bisa tercatat ganda bila setorannya dibuka ulang:

   ```sql
   UPDATE production_batches AS batch
   SET source_shift_id = shift.id
   FROM shifts AS shift
   WHERE batch.source_shift_id IS NULL
     AND batch.note LIKE '[RETUR-SHIFT:%'
     AND shift.id::text = substring(batch.note from '^\[RETUR-SHIFT:([^\]]+)\]');
   ```

## Hasil pengukuran

Diukur lokal pada build produksi dengan data seed, cache auth hangat. Kolom "sebelum" adalah perkiraan dari kode, bukan pengukuran.

| Halaman | Sebelum | Sesudah |
| --- | --- | --- |
| Cek berkala kasir tanpa perubahan | ±14 | 1 |
| `/shift/pos` | ±14 | 9 |
| `/shift` | ±9 | 1 |
| Beranda staff | ±15 | 13 |
| Ringkasan admin | 15 | 12 |
| Ikhtisar laporan | ±19 | 16 |

Produksi (belum diisi):

| Tahap | Tanggal | Query per jam sibuk | Pengguna aktif |
| --- | --- | --- | --- |
| Kondisi awal (Q00) | | | |
| Setelah P1 | | | |
| Setelah P2 | | | |

## Catatan

- Sudah dicek dan bukan penyebab: N+1 di `src/queries/`, lazy loading ORM, infinite loop `useEffect`, dan middleware (tidak ada). Prefetch `<Link>` juga tidak memicu query, berdasarkan pembacaan kode Next 16.4.5.
- Centang tugas yang selesai, lalu isi tabel pengukuran setelah setiap tahap.
