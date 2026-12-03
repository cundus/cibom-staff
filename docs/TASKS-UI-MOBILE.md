# Task List & Implementation Plan — Perbaikan UI & Pengalaman Mobile

Dibuat: 3 Des 2026. Status: `[ ]` belum, `[~]` dikerjakan, `[x]` selesai.

Dokumen ini memfokuskan perbaikan keterbacaan teks dan intuisi navigasi/alur di layar HP (mobile-first), berdasarkan audit codebase saat ini yang masih banyak memakai ukuran font `9px–11px` serta `maximumScale: 1` yang mengunci zoom di HP.

---

## Ringkasan Status & Urutan Eksekusi

| ID | Task | Prioritas | Estimasi | Fokus Utama | Status |
| --- | --- | --- | --- | --- | --- |
| U01 | Fondasi Tipografi, Viewport & Komponen UI Inti | P1 | M | `layout.tsx`, `globals.css`, `ui/*` | [x] |
| U02 | Navigasi Mobile & Sheet Menu yang Intuitif | P1 | M | `app-shell.tsx`, `report-mobile-nav.tsx`, `finance-page.tsx` | [x] |
| U03 | Pengalaman Mobile Alur Kasir & Shift (POS, Buka/Tutup Shift, Pengeluaran) | P1 | L | `pos-screen.tsx`, `open-shift-form.tsx`, `close-shift-form.tsx`, `shift-expenses.tsx`, `dashboard`, `riwayat` | [x] |
| U04 | Filter, Kartu KPI & Tabel Mobile untuk Laporan & Keuangan | P1 | L | `report-page.tsx`, `finance-page.tsx`, `data-table.tsx`, `/admin/laporan/**`, `/admin/keuangan/**` | [x] |
| U05 | Halaman Admin Operasional Mobile (Ringkasan, Persetujuan & Data Master) | P2 | M | `/admin/page.tsx`, `/admin/persetujuan/**`, `/admin/produk`, `/admin/staff`, `/admin/cabang`, `/admin/kategori-pengeluaran` | [x] |
| U06 | Audit Akhir Mobile (Profil, Login, Detail Shift/Transaksi & Verifikasi Tanpa `text-[10px]`) | P2 | S | `login`, `profil`, `shifts/[id]`, `audit`, cek regresi | [x] |

Urutan eksekusi yang disarankan: **U01 → U02 → U03 → U04 → U05 → U06**.

---

## Standar UI Mobile yang Diterapkan (Berlaku untuk Semua Task)

1. **Skala Tipografi Minimum (Anti-Teks Kekecilan):**
   - **Teks utama, isi tabel, label form, tombol aksi:** minimal `14px` (`text-sm`).
   - **Input form di mobile (`<input>`, `<select>`, `<textarea>`):** minimal `16px` (`text-base sm:text-sm`) agar Safari iOS tidak auto-zoom saat mengetik dan teks nyaman dibaca.
   - **Teks sekunder, metadata, badge, chip filter, header tabel, caption:** minimal `12px` (`text-xs`).
   - **Hapus penggunaan `text-[9px]`, `text-[10px]`, dan `text-[11px]`** di seluruh komponen dan halaman (kecuali bila ada alasan dekoratif yang sangat spesifik — targetnya 0 pada teks informasi).
2. **Ukuran Tap Target Nyaman di Jempol:**
   - Tombol aksi, item menu mobile, tab, dan input minimal tinggi `44px` (`min-h-11`) di layar mobile (`< sm`).
   - Jarak antar tombol aksi minimal `8px` (`gap-2`) agar tidak salah pencet.
3. **Aksesibilitas Viewport:**
   - Hapus `maximumScale: 1` di `src/app/layout.tsx` (sekaligus menyelesaikan `T22` di `TECH-FIXES.md`) agar pengguna tetap bisa pinch-to-zoom kapan saja.
4. **Kejelasan Hierarki di Layar Sempit (`360px–430px`):**
   - Prioritaskan 1–2 informasi terpenting per baris/kartu; hindari menjejalkan 4–5 kolom kecil sejajar di HP.
   - Aksi utama mudah dijangkau (sticky/bottom bar bila alur transaksi), dan status penting (stok habis, pending, selisih, void) langsung terbaca sekilas.

---

## U01 — Fondasi Tipografi, Viewport & Komponen UI Inti

**Tujuan:** Memperbaiki fondasi global dan komponen bersama (`src/components/ui/*`) sehingga seluruh halaman otomatis mendapatkan peningkatan keterbacaan dasar.

### Rencana Implementasi
1. **Viewport & Global CSS (`src/app/layout.tsx`, `src/app/globals.css`)**
   - Hapus `maximumScale: 1` dari `export const viewport` di `src/app/layout.tsx`.
   - Periksa ukuran font dasar input/button/card di `src/app/globals.css` agar konsisten minimal `text-sm` (dan `text-base sm:text-sm` pada input mobile).
2. **Komponen UI Inti (`src/components/ui/`)**
   - `stat-card.tsx`: naikkan label ke `text-xs sm:text-[13px]`, `change` & `hint` dari `text-[10px]`/`text-[11px]` ke `text-xs`, pastikan angka KPI (`value`) tidak terpotong terlalu kecil di layar sempit.
   - `page-header.tsx`: naikkan `eyebrow` dari `text-[11px]` ke `text-xs`, `SectionHeader` description dari `text-xs` ke `text-sm` jika relevan, rapikan stack tombol `actions` di mobile (`w-full sm:w-auto` bila perlu).
   - `badge.tsx`, `field.tsx`, `label.tsx`, `button.tsx`, `pagination.tsx`, `period-change.tsx`, `empty-state.tsx`, `money-input.tsx`: naikkan semua `text-[10px]`/`text-[11px]` ke minimal `text-xs`, pastikan tombol & input mobile memenuhi tinggi `min-h-11` (`sm:min-h-10`).
   - `modal.tsx`: pastikan modal di mobile tampil nyaman sebagai bottom-sheet penuh/lebar dengan header & tombol tutup besar (`size-10`), padding lega, dan scroll area yang tidak terpotong keyboard/bottom bar.

### Checklist U01
- [x] `maximumScale: 1` dihapus di `src/app/layout.tsx`.
- [x] Seluruh komponen `src/components/ui/*` bebas `text-[9px]`/`text-[10px]`/`text-[11px]`.
- [x] Input mobile minimal `16px` (`text-base sm:text-sm`) dan tap target tombol nyaman (`>= 44px`).
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm build` lulus.

---

## U02 — Navigasi Mobile & Sheet Menu yang Intuitif

**Tujuan:** Membuat navigasi di HP terasa natural seperti aplikasi native — tidak lagi memakai grid 3 kolom kecil yang menumpuk semua sub-menu sekaligus.

### Rencana Implementasi
1. **Bottom Navigation (`src/components/app-shell.tsx`)**
   - Naikkan label tab bottom nav dari `text-[10px]` ke `text-xs` (12px) dengan tinggi bar nyaman (`min-h-[64px]`) dan indikator aktif yang jelas.
   - Top bar mobile: tampilkan judul halaman aktif atau brand + tanggal yang rapi (`text-xs`), tombol profil/avatar jelas.
2. **Sheet "Menu" Mobile (`src/components/app-shell.tsx`)**
   - Ganti tampilan grid 3 kolom sempit (`grid-cols-3`) yang menampilkan semua 12 sub-menu laporan sekaligus menjadi **daftar vertikal bersih dengan accordion collapsible** (sama intuitifnya dengan sidebar desktop!).
   - Setiap baris menu punya ikon jelas, teks `text-sm font-semibold`, tinggi minimal `44px`, dan chevron untuk sub-menu (*Laporan penjualan*, *Keuangan*).
   - Tampilkan kartu info pengguna & tombol **Keluar** di bagian atas/bawah sheet menu agar gampang diakses tanpa harus masuk `/profil`.
3. **Navigasi Sub-halaman Mobile (`src/components/report-mobile-nav.tsx`, `src/components/finance-page.tsx`)**
   - Naikkan ukuran chip navigasi dari `text-[11px]` ke `text-xs` (`py-2 px-3.5`) agar mudah disentuh dan dibaca.
   - Beri indikator scroll/fade yang jelas atau dropdown selector alternatif untuk daftar panjang (12 halaman laporan) agar user tidak perlu geser horizontal terlalu jauh.

### Checklist U02
- [x] Bottom nav mobile memakai teks `text-xs` dengan tap target lega.
- [x] Sheet "Menu" mobile diubah dari grid 3 kolom padat menjadi daftar vertikal dengan accordion sub-menu.
- [x] Chip navigasi mobile di Laporan & Keuangan naik ke `text-xs` dan mudah di-tap.
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm build` lulus.

---

## U03 — Pengalaman Mobile Alur Kasir & Shift (Prioritas Lapangan)

**Tujuan:** Memastikan alur harian yang paling sering dipakai di HP (**Dashboard Staff → Buka Shift → POS Jualan → Catat Pengeluaran → Tutup Shift → Riwayat**) cepat, besar, jelas, dan minim salah pencet.

### Rencana Implementasi
1. **POS Jualan (`src/app/(app)/shift/pos/pos-screen.tsx`)** — *(saat ini 43 teks `10–11px`)*
   - Naikkan semua label produk, harga, sisa stok, badge kategori, dan teks keranjang ke minimal `text-xs` (metadata) dan `text-sm`/`text-base` (nama produk, harga, total).
   - Perbesar tombol `+` / `-` qty dan tombol bayar/checkout (`min-h-11`/`min-h-12`).
   - Pastikan ringkasan keranjang bawah (sticky bottom bar) jelas menampilkan jumlah item, total bayar besar, dan CTA "Bayar" yang kontras.
2. **Buka & Tutup Shift (`open-shift-form.tsx`, `close-shift-form.tsx`, `shift/close/page.tsx`)** — *(48 teks `10–11px`)*
   - Perbesar label & input stok awal, kas awal, hitung uang fisik, dan hitung sisa stok fisik.
   - Rapikan tampilan selisih kas & ringkasan tutup shift di layar sempit agar tidak penuh angka kecil berdempetan.
3. **Pengeluaran Shift (`src/components/shift-expenses.tsx`)**
   - Naikkan ukuran font daftar pengeluaran, status review, dan form tambah pengeluaran.
4. **Beranda Staff & Riwayat (`src/app/(app)/dashboard/page.tsx`, `src/app/(app)/riwayat/page.tsx`)** — *(34 teks `10–11px`)*
   - Buat CTA utama ("Buka Shift" / "Lanjut Jualan") dominan dan jelas di bagian atas layar HP.
   - Kartu riwayat shift di HP tampilkan 2–3 metrik kunci (tanggal/cabang, omzet, status setoran) dengan ukuran teks nyaman dibaca.

### Checklist U03
- [x] `pos-screen.tsx` bebas `text-[10px]`/`text-[11px]`; kartu produk, qty stepper, dan checkout nyaman dipakai 1 tangan di HP.
- [x] `open-shift-form.tsx`, `close-shift-form.tsx`, `shift-expenses.tsx` rapi & jelas di viewport `360px–430px`.
- [x] `dashboard/page.tsx` dan `riwayat/page.tsx` bebas teks kekecilan dan alur CTA langsung terbaca.
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm build` lulus.

---

## U04 — Filter, Kartu KPI & Tabel Mobile untuk Laporan & Keuangan

**Tujuan:** Membuat halaman Laporan Penjualan (12 sub-halaman) dan Keuangan (3 sub-halaman) tetap enak dibaca di HP tanpa harus menyipitkan mata.

### Rencana Implementasi
1. **Filter Bar Mobile (`src/components/report-page.tsx`, `src/components/finance-page.tsx`)**
   - Naikkan seluruh tombol preset periode, label filter, dan dropdown dari `text-[10px]`/`text-[11px]` ke `text-xs`/`text-sm`.
   - Di mobile (`< sm`), buat filter lanjutan (custom tanggal, cabang, staff) dapat di-expand/collapse dari satu baris ringkas (menampilkan periode & filter aktif) agar KPI utama langsung terlihat di atas layar tanpa scroll panjang.
2. **Data Table & Tabel Laporan (`src/components/data-table.tsx`)**
   - Naikkan header & sel tabel ke minimal `text-xs` (header) dan `text-sm` (isi).
   - Pastikan scroll horizontal tabel punya padding/indikator yang jelas dan kolom pertama (nama/tanggal) mudah dibaca, atau gunakan card-view responsif (`sm:hidden` / `hidden sm:table`) untuk daftar yang paling sering dibuka di HP.
3. **Halaman Laporan & Keuangan (`src/app/(app)/admin/laporan/**`, `src/app/(app)/admin/keuangan/**`)**
   - Bersihkan seluruh `text-[10px]`/`text-[11px]` (termasuk `laporan/page.tsx` yang saat ini memiliki 47 kemunculan, `pembayaran`, `pengeluaran`, `kas`, `keuangan/*`).
   - Pastikan grid KPI di mobile menggunakan `grid-cols-1` atau `grid-cols-2` dengan spacing lega agar angka Rupiah jutaan tidak terpotong (`truncate`) menjadi tidak terbaca.

### Checklist U04
- [x] `report-page.tsx`, `finance-page.tsx`, dan `data-table.tsx` bebas `text-[10px]`/`text-[11px]` dan filter mobile ringkas/collapsible.
- [x] Semua halaman di `/admin/laporan/**` dan `/admin/keuangan/**` mudah dibaca di HP (KPI tidak terpotong, font minimal `text-xs`/`text-sm`).
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm build` lulus.

---

## U05 — Halaman Admin Operasional Mobile (Ringkasan, Persetujuan & Data Master)

**Tujuan:** Merapikan halaman yang sering dipakai admin/owner lewat HP untuk memantau harian, menyetujui transaksi, dan mengelola data master.

### Rencana Implementasi
1. **Ringkasan Admin (`src/app/(app)/admin/page.tsx`)** — *(24 teks `10–11px`)*
   - Naikkan skala teks kartu ringkasan, antrian persetujuan, dan daftar shift terbaru.
2. **Antrian Persetujuan (`src/app/(app)/admin/persetujuan/{pengeluaran,qris,setoran}/**`)**
   - Pastikan tombol aksi *Setujui / Tolak / Verifikasi / Buka kembali* di HP berjejer rapi dengan tap target `>= 44px` dan nominal + alasan langsung menonjol.
3. **Data Master (`admin/produk`, `admin/staff`, `admin/cabang`, `admin/kategori-pengeluaran`)**
   - Bersihkan `text-[10px]`/`text-[11px]` di `product-manager.tsx`, `staff-manager.tsx`, `branch-manager.tsx`, `category-manager.tsx`.
   - Pastikan info HPP, Margin, Harga Jual, dan tombol Edit/Status pada kartu mobile rapi dan tidak bertumpuk.

### Checklist U05
- [x] `/admin/page.tsx` dan 3 halaman `/admin/persetujuan/**` nyaman di-tap & dibaca di HP.
- [x] 4 halaman Data Master bebas `text-[10px]`/`text-[11px]` dan kartu mobile lega.
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm build` lulus.

---

## U06 — Audit Akhir Mobile & Verifikasi Regresi

**Tujuan:** Menuntaskan sisa halaman (`login`, `profil`, `shifts/[id]`, `admin/audit`) dan memastikan tidak ada lagi teks `9px–11px` yang tersisa di seluruh `src/`.

### Rencana Implementasi
1. Rapikan sisa halaman:
   - `src/app/login/page.tsx` & `login-form.tsx`
   - `src/app/(app)/profil/page.tsx`
   - `src/app/(app)/shifts/[id]/page.tsx` (+ modal actions)
   - `src/app/(app)/admin/audit/page.tsx`
   - `src/components/daily-sales-chart.tsx`, `sales-patterns.tsx`, `reversal-badge.tsx`, `reversal-dialog.tsx`
2. Jalankan pemeriksaan grep untuk memastikan `text-\[(8|9|10|11)px\]` di `src/` sudah nol (atau hanya menyisakan pengecualian yang disengaja).
3. Verifikasi penuh: `pnpm typecheck`, `pnpm lint`, `pnpm build`, dan uji tampilan di viewport mobile (`375px` & `390px`).

### Checklist U06
- [x] Halaman `login`, `profil`, `shifts/[id]`, dan `admin/audit` rapi di mobile.
- [x] Pemeriksaan `text-[(8|9|10|11)px]` di `src/` bersih (0 match).
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm build` lulus.
