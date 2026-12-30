/**
 * Kategori Buku kas. Nama yang sama dengan kategori pengeluaran shift sengaja
 * disamakan supaya biaya sejenis tergabung di laporan. Uang harian dan bahan
 * tidak ada di sini: uang harian dicatat di shift, bahan di Belanja barang.
 */
export const FINANCE_CATEGORIES = {
  EXPENSE: [
    "Gaji bulanan",
    "Bonus",
    "Sewa",
    "Listrik, lapak & iuran",
    "Bensin & parkir",
    "Kebersihan & sampah",
    "Peralatan",
    "Lainnya",
  ],
  INCOME: ["Pemasukan lain"],
} as const;

export function isFinanceCategory(type: "INCOME" | "EXPENSE", name: string) {
  return (FINANCE_CATEGORIES[type] as readonly string[]).includes(name);
}

/** Keterangan yang kemungkinan sudah tercatat otomatis di tempat lain. */
export function recordedElsewhere(description: string): string | null {
  if (/\b(uang|gaji|upah)\s+harian\b|\bharian\s+kar[iy]a/i.test(description)) {
    return "Uang harian yang diambil dari laci sudah tercatat di shift. Jangan dicatat lagi di sini.";
  }
  if (/\b(gas|minyak|plastik|kresek|bumbu|tepung|bahan|tusuk)\b/i.test(description)) {
    return "Belanja bahan dicatat di menu Belanja barang, supaya tidak terhitung dua kali.";
  }
  return null;
}
