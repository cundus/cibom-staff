# UI kit

Komponen UI ada di `src/components/ui`. Isinya gabungan dua sumber:

| Sumber | Komponen | Catatan |
| --- | --- | --- |
| Buatan CIBOM | `button`, `badge`, `avatar`, `field` (`Input`, `Select`, `Textarea`, `Field`), `modal`, `money-input`, `empty-state`, `page-header`, `stat-card` | Pakai ini dulu untuk tombol, form, dan badge. |
| [shadcn/ui](https://ui.shadcn.com) (Radix) | `dialog`, `sheet`, `alert-dialog`, `dropdown-menu`, `popover`, `tooltip`, `tabs`, `table`, `card`, `skeleton`, `separator`, `switch`, `checkbox`, `radio-group`, `label`, `scroll-area`, `calendar`, `pagination` | Untuk interaksi yang rumit: menu, tab, tabel, date picker, konfirmasi. |

Komponen komposit yang dibangun di atas UI kit ada langsung di `src/components`, mis. `data-table.tsx`.

## Tabel data (SSR)

`DataTable` (`src/components/data-table.tsx`) adalah server component untuk tabel dengan sorting, pagination, dan pencarian. Semua state tersimpan di query string (`page`, `size`, `sort`, `dir`, `q`) lewat link dan form GET biasa, jadi tidak perlu JS di klien. Filter lain di URL (mis. `from`, `to`, `branchId`) ikut terbawa.

1. Di `page.tsx`, baca state dengan `parseTableParams(searchParams, { sortKeys, defaultSort })` dari `@/lib/data-table`. Hanya `sortKeys` yang terdaftar yang diterima dari URL.
2. Query database memakai `state.sort`, `state.dir`, `state.q`, `.limit(state.pageSize)`, dan `.offset(state.offset)`, lalu kembalikan `rows` dan `total`. Sorting, pencarian, dan pagination dijalankan oleh query, bukan oleh komponen.
3. Render `<DataTable columns rows total state pathname searchParams getRowKey />`. Opsi lain: `getRowHref` (seluruh baris jadi link), `search`, `showPageSize`, `actions`, dan `empty`. Per kolom tersedia `sortKey`, `sortFirst`, `align`, dan `hideBelow`.

Kalau ada dua tabel di satu halaman, beri `prefix` berbeda (mis. `"trx_"`) supaya parameter URL-nya tidak bentrok. Contoh lengkap ada di JSDoc komponen.

## Menambah komponen shadcn

```bash
pnpm dlx shadcn@latest add <nama>      # mis. command, accordion, chart
```

- Jika CLI bertanya **overwrite `button.tsx`**, jawab **No**. `button.tsx` sudah menyediakan `buttonVariants` beserta alias varian shadcn (`default`, `outline`, `destructive`, `link`) dan ukurannya (`xs`, `icon-sm`, …), jadi komponen shadcn yang bergantung padanya tetap berfungsi dengan gaya brand.
- Jangan menambahkan `avatar`, `badge`, atau `field` dari shadcn karena akan menimpa komponen CIBOM. Kalau memang butuh, ganti nama atau gabungkan secara manual.
- Komponen shadcn mengimpor `cn` dari package `cn` (milik shadcn). Kode aplikasi memakai `cn` dari `@/lib/utils`; hasilnya sama.

## Warna dan token

Token semantik shadcn (`primary`, `muted-foreground`, `border`, `ring`, `sidebar`, `chart-1..5`, …) dipetakan ke palet CIBOM di bagian bawah `src/app/globals.css`. Ubah warna di sana, bukan di dalam file komponen.

| Token shadcn | Warna CIBOM |
| --- | --- |
| `background` / `card` | canvas / surface |
| `foreground` | ink |
| `primary` | brand (oranye) |
| `muted-foreground` | teks abu-cokelat (dulu `text-muted`) |
| `destructive` | berry |
| `border` / `input` | line |
| `sidebar` | espresso |

Kelas `text-muted` yang lama sudah diganti menjadi `text-muted-foreground`. `bg-muted` sekarang berarti latar krem muda.

Aplikasi belum punya dark mode, jadi tidak ada blok `.dark`.

## Contoh

```tsx
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

<DropdownMenu>
  <DropdownMenuTrigger asChild>
    <Button variant="secondary" size="sm">Aksi</Button>
  </DropdownMenuTrigger>
  <DropdownMenuContent align="end">
    <DropdownMenuItem>Edit</DropdownMenuItem>
    <DropdownMenuItem variant="destructive">Nonaktifkan</DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>

<Button asChild variant="dark">
  <Link href="/admin/laporan">Lihat laporan</Link>
</Button>
```
