import type { ReactNode } from "react";
import { cn } from "@/lib/format";

type BadgeTone =
  | "neutral"
  | "brand"
  | "success"
  | "warning"
  | "danger"
  | "dark"
  | "outline";

const toneClasses: Record<BadgeTone, string> = {
  neutral: "bg-[#f5ede4] text-[#755f4f]",
  brand: "bg-brand-soft text-brand-dark",
  success: "bg-leaf-soft text-leaf",
  warning: "bg-sun-soft text-[#8a6107]",
  danger: "bg-berry-soft text-berry",
  dark: "bg-espresso text-white",
  outline: "border border-line bg-white text-muted-foreground",
};

export function Badge({
  children,
  tone = "neutral",
  className,
  dot = false,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] leading-none font-semibold whitespace-nowrap",
        toneClasses[tone],
        className,
      )}
    >
      {dot ? (
        <span
          className={cn(
            "size-1.5 rounded-full",
            tone === "success"
              ? "bg-leaf"
              : tone === "danger"
                ? "bg-berry"
                : tone === "warning"
                  ? "bg-[#b5810a]"
                  : tone === "brand"
                    ? "bg-brand"
                    : "bg-current",
          )}
        />
      ) : null}
      {children}
    </span>
  );
}
