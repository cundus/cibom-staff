# Perbaikan Teknis CIBOM Staff

Terakhir diperbarui: 1 Desember 2026.

Daftar tugas hasil review kode menyeluruh (commit `41b924d`). Fokusnya perbaikan teknis: keamanan, ketahanan data, dan kebersihan kode. Kontrol bisnis yang butuh alur baru (persetujuan pengeluaran F01, referensi QRIS F03, hitung stok saat tutup shift F04) tetap dilacak di [`ROADMAP.md`](ROADMAP.md) Fase 1 dan [`AUDIT-FRAUD.md`](AUDIT-FRAUD.md).

Urutan pengerjaan mengikuti prioritas: **P1** dulu, lalu **P2**, lalu **P3**.

## P1 — Keamanan dan integritas data

- [x] **T01. Harga jual diambil dari master saat buka shift** (F02)
  - Lokasi: `src/services/shifts.ts` (`openShift`, select produk ± L56 dan insert `shiftStock` ± L89).
  - Tambahkan `sellPrice` ke select produk, lalu simpan `unitPrice: product.sellPrice`. Abaikan `item.unitPrice` dari request.
  - Hapus `unitPrice` dari schema input di `src/lib/validation.ts` dan jadikan kolom harga di `open-shift-form.tsx` hanya-baca.
  - Selesai jika: request dengan `unitPrice` berbeda tetap menyimpan harga master.
  - Sisa celah: staff masih bisa membuat produk baru dengan harga bebas lewat `POST /api/products` (lihat M1 di review). Tutup bersama alur "Pengajuan master" di ROADMAP.

- [x] **T02. Cegah injeksi formula di ekspor CSV**
  - Lokasi: `src/services/reports.ts`, fungsi `csvCell` (± L198).
  - Jika teks diawali `=`, `+`, `-`, `@`, tab, atau carriage return, tambahkan `'` di depannya. Angka (`typeof value === "number"`) dibiarkan apa adanya supaya nominal negatif tetap terbaca sebagai angka.
  - Selesai jika: keterangan pengeluaran `=HYPERLINK(...)` muncul sebagai teks biasa saat CSV dibuka di Excel.

- [x] **T03. Satukan pesan error login**
  - Lokasi: `src/services/auth.ts` (± L20–26).
  - Akun tidak ditemukan dan password salah memakai satu pesan yang sama, misalnya "Data login atau password salah." dengan status 401.
  - Pesan akun nonaktif hanya ditampilkan setelah password terverifikasi benar.
  - Jalankan `verifyPassword` dengan hash dummy saat user tidak ditemukan, supaya waktu respons tidak membocorkan keberadaan akun.

- [x] **T04. Batasi percobaan login**
  - Lokasi: `src/app/api/auth/login/route.ts`.
  - Batasi per identifier dan per IP, misalnya 5 gagal per 15 menit. Simpan hitungan di tabel Postgres, karena instance serverless tidak berbagi memori.
  - Balas dengan 429 dan pesan yang jelas.
  - Implementasi: tabel `login_attempts` (migrasi `0002`), `src/services/login-throttle.ts`. Batas 5 gagal per identifier dan 20 per IP dalam 15 menit.

- [ ] **T05. Lindungi script seed** (guard di kode selesai; cek manual production belum)
  - Lokasi: `src/db/seed.ts` (`TRUNCATE` ± L276).
  - Tolak jalan jika `NODE_ENV === "production"` atau host di `DATABASE_URL` bukan `localhost`/`127.0.0.1`, kecuali ada flag eksplisit `--force-local`.
  - Cek manual: pastikan `NEXT_PUBLIC_SHOW_DEMO` di production tidak bernilai `true`, dan DB production tidak punya akun `admin`/`rina`/`dimas` dengan password demo.

- [x] **T06. Sesi bisa dicabut**
  - Tambah kolom `sessionVersion integer not null default 0` di tabel `users` (migrasi Drizzle baru).
  - Simpan versi di payload JWT (`src/lib/auth.ts`, `createSession`). `getCurrentUser` menolak token yang versinya tidak sama dengan DB.
  - Naikkan versi saat reset password dan nonaktifkan akun (`src/services/staff.ts`), serta tambah aksi "keluarkan dari semua perangkat" di halaman admin staff.
  - Pertimbangkan memperpendek masa berlaku token dari 7 hari.
  - Implementasi: klaim `ver` di JWT, endpoint `DELETE /api/admin/staff/[id]/sessions`, tombol "Keluarkan" di form edit staff. Token lama tanpa `ver` ditolak, jadi semua user login ulang sekali setelah deploy.

## P2 — Ketahanan dan kebenaran

- [x] **T07. Retry saat nomor invoice bentrok**
  - Lokasi: `src/services/sales.ts` (`newInvoiceNumber` L13, insert ± L88).
  - Perpanjang akhiran acak (misalnya 8–10 karakter), dan ulangi insert maksimal 3 kali jika unique violation terjadi pada kolom invoice.

- [x] **T08. Bedakan unique violation saat buka shift**
  - Lokasi: `src/services/shifts.ts` (± L98).
  - Periksa nama constraint di error Postgres. Pesan "sudah ada shift terbuka" hanya untuk constraint shift terbuka; selain itu lempar ulang errornya.
  - Temuan saat dikerjakan: Drizzle 0.45 membungkus error `pg` di `DrizzleQueryError` (`error.cause`), sehingga `isUniqueViolation` lama tidak pernah cocok dan data duplikat (nama cabang/produk, username) dibalas 500, bukan 409. Diperbaiki lewat `pgErrorOf` di `src/services/errors.ts`.

- [x] **T09. Validasi tanggal kalender di filter laporan**
  - Lokasi: `src/lib/report-filters.ts`, `validDateKey` (L19).
  - Setelah parsing, pastikan `jakartaDateKey(date) === value`, supaya `2026-02-31` ditolak dan tidak menyebabkan error di Postgres.

- [x] **T10. Error JSON yang konsisten di route handler**
  - Pindahkan pemanggilan `getApiUser()` ke dalam blok `try` di semua route API, supaya DB yang mati menghasilkan JSON 500, bukan halaman error framework.
  - Implementasi: semua handler dibungkus `withRouteErrors` (`src/lib/api.ts`).

- [x] **T11. Flag `secure` cookie tidak bergantung pada header klien**
  - Lokasi: `src/lib/auth.ts` (± L30).
  - Di production, selalu `secure: true`. Header `x-forwarded-proto` hanya dipakai di development.

- [x] **T12. Security header**
  - Lokasi: `next.config.ts`, fungsi `headers()`.
  - Tambahkan minimal `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, dan `Strict-Transport-Security`. CSP menyusul setelah dicek kompatibel dengan Next.

- [x] **T13. Batasi data laporan hub**
  - Lokasi: `src/services/reports.ts`, `getReportData` (± L49).
  - Hitung KPI dengan agregasi SQL (`SUM`/`COUNT`), bukan memuat semua baris transaksi. Daftar yang ditampilkan diberi limit.
  - Koreksi review: metrik transaksi sudah diagregasi di SQL. Yang tanpa batas adalah daftar shift dan pengeluaran; sekarang diganti `getReportShiftStats`, `getExpenseTotalsByBranch`, dan `getExpenseTotalsByDay`, juga dipakai di laporan cabang, tren harian, dan ekspor.

- [x] **T14. Label total di halaman riwayat**
  - Lokasi: `src/app/(app)/riwayat/page.tsx` (± L32–44).
  - Ganti label menjadi "40 shift terakhir", atau hitung total dengan query agregasi terpisah.

- [x] **T15. Cek kepemilikan shift sebelum query detail**
  - Lokasi: `src/app/(app)/shifts/[id]/page.tsx` (± L49–52).
  - Untuk STAFF, cek pemilik dulu (atau filter `staffId` di query) sebelum memuat detail lengkap.

- [x] **T16. Constraint database tambahan**
  - Migrasi baru dengan CHECK: `quantity > 0` di item transaksi, `total > 0` di transaksi, `sold_qty <= opening_stock` dan `sold_qty >= 0` di `shift_stock`, serta `opening_cash >= 0`.
  - Implementasi: migrasi `0003` (12 constraint, termasuk konsistensi `subtotal` dan `change_amount`). Data production sudah dicek: 0 baris melanggar.

## P3 — Bersih-bersih

- [ ] **T17. Hapus komponen UI yang tidak dipakai** di `src/components/ui/`: `alert-dialog`, `calendar`, `checkbox`, `dialog`, `dropdown-menu`, `popover`, `radio-group`, `scroll-area`, `sheet`, `switch`, `tabs`, `skeleton`, `separator`, `label`, `card`, `pagination`. Cek ulang dengan grep sebelum menghapus.
- [ ] **T18. Rapikan dependency**: hapus `date-fns`, `react-day-picker`, dan paket `cn`. Pindahkan `shadcn` dan `dotenv` ke `devDependencies`.
- [ ] **T19. Hapus helper tak terpakai**: `identifierParts` dan `normalizeUsername` di `src/lib/normalize.ts`, `relativeDayLabel` di `src/lib/format.ts`.
- [ ] **T20. Hapus aset bawaan create-next-app** di `public/` (`file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg`) setelah dipastikan tidak direferensikan.
- [ ] **T21. Perbaiki `components.json`**: alias `@/hooks` menunjuk folder yang tidak ada.
- [ ] **T22. Izinkan zoom**: hapus `maximumScale: 1` di `src/app/layout.tsx` (± L38).
- [ ] **T23. Angka penjualan palsu di halaman login**: ganti dengan ilustrasi netral di `src/app/login/page.tsx` (± L81–123).

## P3 — Test dan tooling

- [ ] **T24. Pasang script test**: tambah `"test"` di `package.json` untuk menjalankan folder `tests/`.
- [ ] **T25. Test untuk perbaikan P1**: harga master (T01), escape CSV (T02), pesan login seragam (T03), dan sesi dicabut (T06).
- [ ] **T26. CI minimal**: jalankan `typecheck`, `lint`, dan `build` di setiap push.

## Catatan

- Setiap tugas yang selesai dicentang dan, bila perlu, `AUDIT-FRAUD.md` atau `ROADMAP.md` ikut diperbarui.
- Nomor baris memakai tanda ± karena bisa bergeser. Cari nama fungsinya jika tidak cocok.

### Catatan desain reversal (R09–R10)

- **Satu dialog untuk semua koreksi.** `src/components/reversal-dialog.tsx` menangani validasi alasan (min. 10 karakter), ringkasan dampak nominal/status, konfirmasi, serta pemetaan error `401/404/409` menjadi pesan yang menyarankan muat ulang. Komponen ini dipakai R02–R08, termasuk pembatalan pengeluaran staff di POS/tutup shift.
- **Badge status tunggal.** `src/components/reversal-badge.tsx` menjadi sumber label `Dibatalkan`, `Dibuka kembali`, dan `Menunggu review ulang` agar daftar, detail, dan laporan tidak berbeda istilah.
- **Koreksi setelah setoran final.** Query antrian pengeluaran/QRIS sekarang membawa `settlementStatus`; tombol reopen disembunyikan bila setoran `VERIFIED` dan diganti tautan ke halaman setoran (R06). Ini mencegah admin mendapat `409` yang tidak perlu.
- **Test invariant.** `tests/reversal-invariants.test.ts` menjaga agar laporan/CSV tidak menghitung `VOID`/`CANCELLED`, kewajiban setor konsisten setelah kombinasi reversal, dan setiap reversal menghasilkan tepat satu audit log.
