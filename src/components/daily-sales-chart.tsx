import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Grafik batang omzet harian. Batang terakhir (hari terbaru) disorot. */
export function DailySalesChart({
  days,
  height = 180,
}: {
  days: { date: string; total: number }[];
  height?: number;
}) {
  const max = Math.max(...days.map((day) => day.total), 1);
  const dense = days.length > 14;

  return (
    <div className="overflow-x-auto pb-1">
      <div
        className="flex items-end gap-1.5 sm:gap-2"
        style={{ height, minWidth: `${Math.max(280, days.length * 34)}px` }}
      >
        {days.map((day, index) => {
          const barHeight = Math.max(3, Math.round((day.total / max) * 100));
          const isLast = index === days.length - 1;
          const dateLabel = new Intl.DateTimeFormat("id-ID", {
            timeZone: "Asia/Jakarta",
            day: "numeric",
            month: "short",
          }).format(new Date(`${day.date}T12:00:00+07:00`));
          return (
            <div
              key={day.date}
              className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
              title={`${dateLabel}: ${formatRupiah(day.total)}`}
            >
              {!dense ? (
                <span className="block text-[8px] font-semibold text-muted-foreground sm:text-[9px]">
                  {day.total > 0 ? `${Math.round(day.total / 1000)}rb` : ""}
                </span>
              ) : null}
              <div className="flex w-full flex-1 items-end">
                <div
                  className={cn(
                    "w-full rounded-t-[5px] transition-all",
                    isLast
                      ? "bg-gradient-to-t from-brand to-[#ff9864]"
                      : "bg-[#f0d1b6] group-hover:bg-[#e6b68e]",
                  )}
                  style={{ height: `${barHeight}%` }}
                />
              </div>
              <span
                className={cn(
                  "max-w-full truncate text-[8px] font-medium text-muted-foreground sm:text-[9px]",
                  isLast && "font-bold text-brand",
                  dense && index % 3 !== 0 && "opacity-0",
                )}
              >
                {dateLabel}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
