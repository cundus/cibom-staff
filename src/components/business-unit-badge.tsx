import { Building2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Badge kecil penanda unit usaha pada kartu/baris data operasional. */
export function BusinessUnitBadge({
  name,
  fallback = "Semua usaha",
  className,
}: {
  name?: string | null;
  fallback?: string;
  className?: string;
}) {
  return (
    <Badge
      tone="brand"
      className={cn("px-1.5 py-0.5 text-xs", className)}
    >
      <Building2 className="size-2.5" />
      {name ?? fallback}
    </Badge>
  );
}
