import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { getSalesPatternReport } from "@/services/reports";

type Patterns = Awaited<ReturnType<typeof getSalesPatternReport>>;

/** Omzet per jam dan per hari dalam seminggu (Asia/Jakarta). */
export function SalesPatterns({ patterns }: { patterns: Patterns }) {
  const { hours, weekdays } = patterns;
  const maxHour = Math.max(...hours.map((h) => h.total), 1);
  const maxDay = Math.max(...weekdays.map((d) => d.averagePerDay), 1);
  const peak = hours.reduce((top, h) => (h.total > top.total ? h : top), hours[0]);
  const busiestDay = weekdays.reduce(
    (top, d) => (d.averagePerDay > top.averagePerDay ? d : top),
    weekdays[0],
  );
  const hasSales = peak.total > 0;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] xl:gap-5">
      <section className="card p-4 sm:p-5">
        <h2 className="font-display text-base font-bold text-ink">Jam ramai</h2>
        <p className="mt-0.5 text-[10px] text-muted-foreground">
          {hasSales
            ? `Paling ramai pukul ${String(peak.hour).padStart(2, "0")}.00–${String(peak.hour + 1).padStart(2, "0")}.00 · total semua jam dalam periode`
            : "Belum ada penjualan pada periode ini"}
        </p>
        <div className="mt-5 flex h-36 items-end gap-[3px]">
          {hours.map((h) => (
            <div
              key={h.hour}
              className="group relative flex h-full min-w-0 flex-1 flex-col justify-end"
              title={`${String(h.hour).padStart(2, "0")}.00 · ${formatRupiah(h.total)} · ${h.count} trx`}
            >
              <div
                className={cn(
                  "w-full rounded-t-[3px] transition-colors",
                  h.total === 0
                    ? "bg-[#f4e9dd]"
                    : h.hour === peak.hour
                      ? "bg-brand"
                      : "bg-[#ffb88a] group-hover:bg-brand",
                )}
                style={{ height: `${Math.max(h.total > 0 ? 4 : 2, (h.total / maxHour) * 100)}%` }}
              />
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex gap-[3px] text-[8px] text-muted-foreground">
          {hours.map((h) => (
            <span key={h.hour} className="min-w-0 flex-1 text-center">
              {h.hour % 3 === 0 ? String(h.hour).padStart(2, "0") : ""}
            </span>
          ))}
        </div>
      </section>

      <section className="card p-4 sm:p-5">
        <h2 className="font-display text-base font-bold text-ink">Hari dalam seminggu</h2>
        <p className="mt-0.5 text-[10px] text-muted-foreground">
          {hasSales
            ? `Rata-rata omzet per hari · terbaik hari ${busiestDay.label}`
            : "Belum ada penjualan pada periode ini"}
        </p>
        <div className="mt-4 space-y-2.5">
          {weekdays.map((d) => (
            <div key={d.weekday} title={`${d.days} hari ${d.label} · total ${formatRupiah(d.total)} · ${d.count} trx`}>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-ink">{d.label}</span>
                <span className="text-muted-foreground">
                  <span className="font-semibold text-ink">{formatRupiah(d.averagePerDay)}</span>
                  {" "}/ hari
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#f4e9dd]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#d98a54] to-sun"
                  style={{ width: `${Math.max(d.averagePerDay > 0 ? 3 : 0, (d.averagePerDay / maxDay) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
