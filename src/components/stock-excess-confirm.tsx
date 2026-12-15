/**
 * Jalan keluar saat barang fisik memang lebih dari catatan (mis. kiriman lebih
 * atau salah catat penjualan). Tanpa ini shift tidak bisa ditutup jujur.
 */
export function StockExcessConfirm({
  items,
  checked,
  onChange,
}: {
  items: { id: string; productName: string; excess: number }[];
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  if (items.length === 0) return null;
  return (
    <label className="mt-2.5 flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#ecd9ac] bg-sun-soft px-3 py-3">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-5 shrink-0 accent-[#c05621]"
      />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-ink">
          Sudah dihitung ulang, barangnya memang lebih
        </span>
        <span className="mt-0.5 block text-xs leading-relaxed text-[#8a6107]">
          {items
            .map((item) => `${item.productName} lebih ${item.excess} pcs`)
            .join(", ")}
          . Tulis alasannya di catatan shift, mis. kiriman lebih atau salah
          catat penjualan. Kantor akan memeriksanya.
        </span>
      </span>
    </label>
  );
}
