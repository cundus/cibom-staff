"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Building2 } from "lucide-react";
import { Select } from "@/components/ui/field";
import { cn } from "@/lib/utils";

export type BusinessUnitFilterOption = {
  id: string;
  name: string;
};

/**
 * Dropdown filter Unit Usaha yang menyimpan pilihannya di query string
 * (`?businessUnitId=`). Parameter filter lain dipertahankan, halaman tabel
 * direset, dan `branchId` dibuang bila cabangnya bukan milik unit baru.
 */
export function BusinessUnitFilter({
  options,
  value,
  label = "Unit usaha",
  allLabel = "Semua unit",
  branchOptions,
  className,
}: {
  options: BusinessUnitFilterOption[];
  value?: string | null;
  label?: string;
  allLabel?: string;
  /** Bila diisi, cabang yang bukan milik unit terpilih akan direset. */
  branchOptions?: readonly { id: string; businessUnitId: string }[];
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  function change(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (next) params.set("businessUnitId", next);
    else params.delete("businessUnitId");

    // Kembali ke halaman pertama agar tabel tidak kosong karena offset lama.
    params.delete("page");

    if (branchOptions && next) {
      const branchId = params.get("branchId");
      const branch = branchOptions.find((item) => item.id === branchId);
      if (branch && branch.businessUnitId !== next) params.delete("branchId");
    }

    const query = params.toString();
    startTransition(() => router.push(query ? `${pathname}?${query}` : pathname));
  }

  return (
    <label
      className={cn(
        "inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line bg-white pl-3 text-xs font-semibold text-muted-foreground",
        pending && "opacity-70",
        className,
      )}
    >
      <Building2 className="size-3.5 shrink-0" />
      <span className="sr-only">{label}</span>
      <Select
        aria-label={label}
        value={value ?? ""}
        onChange={(event) => change(event.target.value)}
        disabled={pending}
        className="min-h-9 rounded-full border-0 bg-transparent py-1 pr-8 pl-1 text-xs font-semibold text-ink shadow-none focus:ring-0"
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </Select>
    </label>
  );
}
