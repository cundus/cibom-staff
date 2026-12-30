import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { buttonClass } from "@/components/ui/button";
import { requireAnyPermission } from "@/lib/auth";
import { cn, formatDate, formatRupiah, formatTime } from "@/lib/format";
import { hasAnyPermission } from "@/lib/permissions";
import { isUuid } from "@/lib/validation";
import { getShiftDetail } from "@/queries";

export const metadata: Metadata = {
  title: "Laporan tutup shift",
};

function Line({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className={cn("flex justify-between gap-3 py-0.5", className)}>
      <span className="min-w-0 break-words">{label}</span>
      <span className="shrink-0 font-bold">{value}</span>
    </div>
  );
}

/**
 * Laporan satu layar setelah shift ditutup. Dibuat ringkas karena staf
 * mengirim screenshot-nya ke kantor.
 */
export default async function ShiftReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireAnyPermission([
    "shift:operate",
    "reports:view",
    "approvals:manage",
    "reversal:manage",
  ]);
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const canViewAllShifts = hasAnyPermission(
    user.role,
    ["reports:view", "approvals:manage", "reversal:manage"],
    user.permissions,
  );
  const shift = await getShiftDetail(
    id,
    canViewAllShifts ? undefined : user.id,
  );
  if (!shift) notFound();
  // Shift berjalan atau yang uangnya belum dihitung tidak punya hasil.
  if (
    shift.status !== "CLOSED" ||
    shift.incomplete ||
    shift.closingCash === null
  ) {
    redirect(`/shifts/${id}`);
  }

  const { closingSales, stock } = shift;
  const expectedCash = shift.expectedCash ?? 0;
  const difference = shift.cashDifference ?? 0;
  const closedAt = shift.completedAt ?? shift.closedAt ?? shift.openedAt;
  // Terkunci seperti saat ditutup: pengeluaran yang baru ditolak admin
  // sesudahnya tetap tampil, supaya laporan sama dengan screenshot staf.
  const rejectedLater = shift.expenses.some(
    (expense) =>
      expense.status === "REJECTED" && (expense.reviewedAt ?? "") > closedAt,
  );
  const listed = shift.expenses
    .filter(
      (expense) =>
        expense.status === "PENDING" ||
        expense.status === "APPROVED" ||
        (expense.status === "REJECTED" && (expense.reviewedAt ?? "") > closedAt),
    )
    .reverse();
  const expenseTotal = shift.openingCash + closingSales.cash - expectedCash;
  // Rincian yang tidak lagi cocok (mis. pernah ditinjau ulang) diganti totalnya.
  const expenses =
    listed.reduce((total, expense) => total + expense.amount, 0) ===
    expenseTotal
      ? listed
      : [{ id: "total", description: "Pengeluaran", amount: expenseTotal }];
  const sum = (pick: (item: (typeof stock)[number]) => number) =>
    stock.reduce((total, item) => total + pick(item), 0);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-white text-sm text-ink">
      <header className="bg-espresso px-4 py-3 text-white">
        <div className="flex justify-between gap-3">
          <span className="min-w-0 font-bold break-words">
            {shift.branch.name}
          </span>
          <span className="shrink-0">
            {formatDate(shift.openedAt, {
              weekday: "long",
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </span>
        </div>
        <div className="flex justify-between gap-3 text-white/80">
          <span className="min-w-0 break-words">{shift.staffNames}</span>
          <span className="shrink-0">
            {formatTime(shift.openedAt)} sampai{" "}
            {formatTime(shift.closedAt ?? shift.openedAt)}
          </span>
        </div>
        <h1 className="mt-2.5 font-semibold text-sun">Total omzet hari ini</h1>
        <p className="font-display text-[40px] leading-none font-extrabold">
          {formatRupiah(closingSales.total)}
        </p>
        <dl className="mt-2 grid grid-cols-2 gap-3">
          {[
            ["QRIS", closingSales.qris] as const,
            ["Tunai", closingSales.cash] as const,
          ].map(([label, amount]) => (
            <div key={label}>
              <dt className="text-white/80">{label}</dt>
              <dd className="font-display text-xl leading-tight font-bold">
                {formatRupiah(amount)}
              </dd>
            </div>
          ))}
        </dl>
      </header>

      <section className="px-4 pt-3">
        <h2 className="font-display text-base leading-tight font-bold">
          Uang hari ini
        </h2>
        <Line
          label="Penjualan QRIS (masuk rekening)"
          value={formatRupiah(closingSales.qris)}
          className="mb-1 border-b border-[#d8c5b4] pb-1.5"
        />
        {shift.openingCash > 0 ? (
          <Line label="Modal awal" value={formatRupiah(shift.openingCash)} />
        ) : null}
        <Line
          label="Penjualan tunai"
          value={formatRupiah(closingSales.cash)}
        />
        {expenses.map((expense) => (
          <Line
            key={expense.id}
            label={expense.description}
            value={`−${formatRupiah(expense.amount)}`}
            className="text-muted-foreground"
          />
        ))}
        {expenses.length === 0 ? (
          <Line
            label="Tidak ada pengeluaran"
            value={formatRupiah(0)}
            className="text-muted-foreground"
          />
        ) : null}
        <Line
          label="Tunai yang harus ada"
          value={formatRupiah(expectedCash)}
          className="mt-1 border-t border-[#d8c5b4] pt-1.5 text-base font-bold"
        />
        <Line
          label="Tunai yang dihitung"
          value={formatRupiah(shift.closingCash)}
        />
        <p
          className={cn(
            "mt-2 flex justify-between gap-3 rounded-xl px-3.5 py-2 font-display text-lg leading-tight font-bold",
            difference === 0
              ? "bg-leaf text-white"
              : difference > 0
                ? "bg-sun text-[#3d2c00]"
                : "bg-berry text-white",
          )}
        >
          <span>
            {difference === 0
              ? "Uang cocok"
              : difference > 0
                ? "Uang lebih"
                : "Uang kurang"}
          </span>
          <span>
            {difference === 0
              ? "Selisih Rp0"
              : formatRupiah(Math.abs(difference))}
          </span>
        </p>
        {rejectedLater ? (
          <p className="mt-1.5 text-xs text-muted-foreground">
            Ada pengeluaran yang ditolak admin setelah shift ditutup. Hasil
            akhirnya ada di Ringkasan shift.
          </p>
        ) : null}
      </section>

      <section className="px-4 pt-3">
        <h2 className="font-display text-base leading-tight font-bold">
          Barang
        </h2>
        <table className="w-full text-center">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="w-2/5 py-1 text-left">
                Nama
              </th>
              <th scope="col">Laku</th>
              <th scope="col">Sisa</th>
              <th scope="col">Rusak</th>
            </tr>
          </thead>
          <tbody>
            {stock.map((item) => (
              <tr key={item.id} className="border-t border-line">
                <th scope="row" className="py-1 text-left font-semibold">
                  {item.productName}
                </th>
                <td className="font-extrabold">{item.soldQty}</td>
                <td>{item.physicalStock ?? "-"}</td>
                <td>{item.wasteQty}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-[#d8c5b4] font-extrabold">
              <th scope="row" className="py-1 text-left">
                Total
              </th>
              <td>{sum((item) => item.soldQty)}</td>
              <td>{sum((item) => item.physicalStock ?? 0)}</td>
              <td>{sum((item) => item.wasteQty)}</td>
            </tr>
          </tfoot>
        </table>
      </section>

      <footer className="mt-auto space-y-2 px-4 pt-3 pb-4 text-center">
        <p className="text-xs font-semibold text-muted-foreground">
          Screenshot layar ini, lalu kirim ke kantor.
        </p>
        <Link
          href={canViewAllShifts ? `/shifts/${id}` : "/dashboard"}
          className={buttonClass({ size: "lg", className: "w-full" })}
        >
          Selesai
        </Link>
      </footer>
    </main>
  );
}
