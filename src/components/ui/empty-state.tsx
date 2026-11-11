import type { ReactNode } from "react";
import { cn } from "@/lib/format";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#ddcdbd] bg-[#fffaf3] px-5 py-10 text-center",
        className,
      )}
    >
      {icon ? (
        <span className="mb-3 grid size-12 place-items-center rounded-2xl bg-white text-brand shadow-sm">
          {icon}
        </span>
      ) : null}
      <h3 className="font-display text-base font-bold text-ink">{title}</h3>
      {description ? (
        <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
