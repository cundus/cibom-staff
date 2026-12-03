import type { ReactNode } from "react";
import { cn } from "@/lib/format";

const accentClasses = {
  brand: "bg-brand-soft text-brand-dark",
  sun: "bg-sun-soft text-[#8a6107]",
  leaf: "bg-leaf-soft text-leaf",
  neutral: "bg-[#f5ede4] text-[#755f4f]",
  dark: "bg-espresso text-white",
};

export function StatCard({
  label,
  value,
  hint,
  change,
  icon,
  accent = "brand",
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  /** Baris perbandingan periode, mis. `<PeriodChange />`. */
  change?: ReactNode;
  icon?: ReactNode;
  accent?: keyof typeof accentClasses;
  className?: string;
}) {
  return (
    <div className={cn("card min-w-0 p-4 sm:p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold text-muted-foreground sm:text-[13px]">{label}</p>
        {icon ? (
          <span
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-[10px]",
              accentClasses[accent],
            )}
          >
            {icon}
          </span>
        ) : null}
      </div>
      <div className="mt-2 truncate font-display text-[clamp(1.35rem,2.5vw,1.8rem)] leading-tight font-bold tracking-[-0.02em] text-ink">
        {value}
      </div>
      {change ? (
        <div className="mt-1 text-xs leading-snug">{change}</div>
      ) : null}
      {hint ? (
        <div className="mt-1.5 text-xs leading-snug text-muted-foreground">{hint}</div>
      ) : null}
    </div>
  );
}
