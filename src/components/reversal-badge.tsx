import { Ban, Clock3, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export type ReversalBadgeKind = "cancelled" | "reopened" | "awaiting-review";

const CONFIG = {
  cancelled: { label: "Dibatalkan", tone: "danger", icon: Ban },
  reopened: { label: "Dibuka kembali", tone: "warning", icon: RotateCcw },
  "awaiting-review": {
    label: "Menunggu review ulang",
    tone: "warning",
    icon: Clock3,
  },
} as const;

/**
 * Penanda status reversal yang dipakai konsisten di daftar, detail, dan
 * laporan: `Dibatalkan`, `Dibuka kembali`, dan `Menunggu review ulang`.
 */
export function ReversalBadge({
  kind,
  count,
  className,
  showIcon = true,
}: {
  kind: ReversalBadgeKind;
  count?: number;
  className?: string;
  showIcon?: boolean;
}) {
  const config = CONFIG[kind];
  const Icon = config.icon;

  return (
    <Badge tone={config.tone} className={className}>
      {showIcon ? <Icon className="size-2.5" /> : null}
      {config.label}
      {count && count > 0 ? ` ${count}×` : null}
    </Badge>
  );
}
