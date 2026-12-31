import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Banknote,
  CheckCircle2,
  ChevronRight,
  CircleCheck,
  Clock3,
  Coins,
  Cookie,
  ReceiptText,
  ShoppingBasket,
  Sparkles,
  Store,
  TrendingUp,
} from "lucide-react";
import { AttendanceReminder } from "@/components/attendance-reminder";
import { IncomingDeliveryCard } from "@/components/outlet-delivery-check";
import { paymentLabel } from "@/components/payment-kind-badge";
import { ShiftStockCard } from "@/components/shift-stock-card";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/lib/auth";
import {
  formatDate,
  formatLongDate,
  formatRupiah,
  formatTime,
  greeting,
  shiftDuration,
} from "@/lib/format";
import { OUTLET_REQUEST_STATUS } from "@/lib/outlet-requests";
import { getPendingRestocksForShift, getStaffDashboardData } from "@/queries";
import {
  getLatestOutletRequest,
  listIncomingOutletDeliveries,
} from "@/queries/outlet-requests";

export const metadata: Metadata = {
  title: "Beranda",
};

export default async function DashboardPage() {
  const user = await requirePermission("shift:operate");
  const [data, latestRequest] = await Promise.all([
    getStaffDashboardData(user.id),
    getLatestOutletRequest(user.id),
  ]);
  const activeShift = data.activeShift;
  const [deliveries, pendingRestocks] = activeShift
    ? await Promise.all([
        listIncomingOutletDeliveries(activeShift.branch.id),
        getPendingRestocksForShift(activeShift.id, user.id),
      ])
    : [[], []];
  const requestStatus = latestRequest
    ? OUTLET_REQUEST_STATUS[latestRequest.status]
    : null;
  const firstWord = user.name.split(" ")[0];
  const recent = activeShift?.recentTransactions.slice(0, 5) ?? [];

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <span className="size-1.5 rounded-full bg-brand" />
            {formatLongDate(new Date())}
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] leading-tight font-extrabold tracking-[-0.03em] text-ink">
            {greeting()}, {firstWord}{" "}
            <span className="inline-block origin-bottom-right -rotate-6">👋</span>
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {activeShift
              ? "Shift kamu sedang berjalan. Semangat jualannya!"
              : "Belum ada shift aktif. Yuk siapkan gerobak hari ini."}
          </p>
        </div>
        <div className="hidden items-center gap-2 rounded-full border border-line bg-white px-3.5 py-2 text-xs font-semibold text-muted-foreground shadow-sm sm:flex">
          <Clock3 className="size-3.5 text-brand" />
          {formatTime(new Date())} WIB
        </div>
      </div>

      <AttendanceReminder staffId={user.id} />

      {activeShift ? (
        <section className="relative overflow-hidden rounded-[28px] bg-espresso p-5 text-white shadow-[0_24px_60px_-32px_rgba(43,27,18,0.8)] sm:p-7">
          <div className="pointer-events-none absolute inset-0">
            <div className="absolute -top-24 -right-12 size-80 rounded-full bg-brand/30 blur-3xl" />
            <div className="absolute -bottom-32 left-24 size-72 rounded-full bg-sun/10 blur-3xl" />
            <div className="dotted-light absolute inset-0 opacity-25" />
          </div>

          <div className="relative grid gap-6 lg:grid-cols-[1.35fr_1fr] lg:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold tracking-[0.08em] text-white uppercase backdrop-blur">
                  <span className="relative flex size-1.5">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#7ce2b0] opacity-60" />
                    <span className="relative inline-flex size-1.5 rounded-full bg-[#7ce2b0]" />
                  </span>
                  Shift berjalan
                </span>
                <span className="text-xs text-white/60">
                  {formatTime(activeShift.openedAt)} · {shiftDuration(activeShift.openedAt)}
                </span>
              </div>

              <div className="mt-4 flex items-center gap-2.5">
                <span className="grid size-9 place-items-center rounded-xl bg-white/10 text-sun">
                  <Store className="size-[18px]" />
                </span>
                <div>
                  <p className="text-xs text-white/60">Cabang aktif</p>
                  <h2 className="font-display text-lg leading-tight font-bold text-white">
                    {activeShift.branch.name}
                  </h2>
                  {activeShift.members.length > 1 ? (
                    <p className="mt-0.5 text-xs text-white/60">
                      Dijaga{" "}
                      {activeShift.members
                        .map((member) => member.name)
                        .join(" & ")}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-6">
                <p className="text-xs font-medium text-white/60">
                  Omzet shift ini
                </p>
                <p className="mt-1 font-display text-[clamp(2.1rem,6vw,3.4rem)] leading-none font-extrabold tracking-[-0.035em] text-white">
                  {formatRupiah(activeShift.totals.totalSales)}
                </p>
                <dl className="mt-4 grid max-w-sm grid-cols-2 gap-3">
                  {[
                    {
                      label: "Kas",
                      value: activeShift.expectedCash,
                      hint: "Tunai dikurangi pengeluaran",
                    },
                    {
                      label: "QRIS",
                      value: activeShift.totals.totalQrisSales,
                      hint: "Masuk rekening",
                    },
                  ].map((item) => (
                    <div key={item.label}>
                      <dt className="text-xs font-medium text-white/60">
                        {item.label}
                      </dt>
                      <dd className="mt-0.5 font-display text-xl leading-tight font-bold text-white">
                        {formatRupiah(item.value)}
                      </dd>
                      <dd className="mt-0.5 text-xs text-white/60">
                        {item.hint}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                <Link
                  href="/shift/pos"
                  className={buttonClass({
                    variant: "sun",
                    size: "lg",
                    className: "w-full sm:w-auto",
                  })}
                >
                  <ShoppingBasket className="size-4.5" />
                  Lanjut jualan
                  <ArrowRight className="size-4" />
                </Link>
                <Link
                  href="/shift/close"
                  className={buttonClass({
                    variant: "ghost",
                    size: "lg",
                    className:
                      "w-full border border-white/15 bg-white/5 text-white hover:bg-white/10 hover:text-white sm:w-auto",
                  })}
                >
                  Tutup shift
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-1">
              {[
                {
                  icon: ReceiptText,
                  label: "Transaksi",
                  value: `${activeShift.totals.totalTransactions}×`,
                  sub: "struk tercatat",
                },
                {
                  icon: Cookie,
                  label: "Produk terjual",
                  value: `${activeShift.totals.totalItemsSold}`,
                  sub: "item keluar",
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-2xl border border-white/10 bg-white/[0.065] p-3 backdrop-blur-sm sm:flex sm:items-center sm:gap-3 sm:p-3.5"
                >
                  <span className="mb-2 grid size-8 shrink-0 place-items-center rounded-lg bg-white/10 text-sun sm:mb-0">
                    <item.icon className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs leading-tight text-white/55">
                      {item.label}
                    </p>
                    <p className="mt-0.5 truncate font-display text-[15px] leading-tight font-bold text-white sm:text-lg">
                      {item.value}
                    </p>
                    <p className="mt-0.5 hidden text-xs text-white/45 sm:block">
                      {item.sub}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <section className="relative overflow-hidden rounded-[28px] border border-[#f1d7c3] bg-[#fff1e5] p-5 sm:p-7">
          <div className="pointer-events-none absolute -top-20 -right-10 size-64 rounded-full bg-sun/35 blur-3xl" />
          <div className="pointer-events-none absolute -right-10 -bottom-24 size-52 rounded-full bg-brand/10 blur-2xl" />
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-xl">
              <Badge tone="brand" dot>
                Belum mulai hari ini
              </Badge>
              <h2 className="mt-3 font-display text-[clamp(1.7rem,4.6vw,2.4rem)] leading-[1.08] font-extrabold tracking-[-0.03em] text-ink">
                Siap jualan?
                <br className="hidden sm:block" /> Buka shift dulu, yuk.
              </h2>
              <p className="mt-2.5 max-w-md text-sm leading-relaxed text-[#7e6756]">
                Isi cabang dan stok hari ini. Setelah itu kamu
                langsung bisa mencatat transaksi dari HP.
              </p>
              <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <Link
                  href="/shift/open"
                  className={buttonClass({ size: "lg", className: "w-full sm:w-auto" })}
                >
                  <Store className="size-4.5" />
                  Buka shift sekarang
                  <ArrowRight className="size-4" />
                </Link>
                <span className="text-center text-xs text-[#9b8574] sm:text-left">
                  ± 2 menit · bisa tambah produk baru
                </span>
              </div>
            </div>

            <div className="relative hidden w-[290px] shrink-0 lg:block">
              <div className="rotate-[3deg] rounded-[22px] border border-[#f0d5bf] bg-white p-4 shadow-[0_24px_45px_-30px_rgba(84,52,25,0.5)]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="grid size-8 place-items-center rounded-xl bg-brand text-white">
                      <Store className="size-4" />
                    </span>
                    <div>
                      <p className="text-xs font-bold text-ink">
                        Buka shift
                      </p>
                      <p className="text-xs text-muted-foreground">2 langkah singkat</p>
                    </div>
                  </div>
                  <Sparkles className="size-4 text-brand" />
                </div>
                <div className="mt-3 space-y-2">
                  {[
                    { label: "Pilih cabang", done: true },
                    { label: "Atur stok hari ini", done: false },
                  ].map((step, index) => (
                    <div
                      key={step.label}
                      className="flex items-center gap-2.5 rounded-xl border border-[#f3e6d9] bg-[#fffbf5] px-2.5 py-2"
                    >
                      <span
                        className={`grid size-6 place-items-center rounded-full text-xs font-bold ${
                          step.done
                            ? "bg-leaf text-white"
                            : "border border-[#dec8b3] bg-white text-muted-foreground"
                        }`}
                      >
                        {step.done ? (
                          <CheckCircle2 className="size-3" />
                        ) : (
                          index + 1
                        )}
                      </span>
                      <span className="text-xs font-semibold text-ink">
                        {step.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="absolute -right-3 -bottom-3 rotate-[-4deg] rounded-xl bg-espresso px-3 py-2 text-xs font-bold text-white shadow-lg">
                Siap dalam 2 menit ⚡
              </div>
            </div>
          </div>
        </section>
      )}

      {deliveries.map((delivery) => (
        <IncomingDeliveryCard key={delivery.id} delivery={delivery} />
      ))}

      {activeShift && activeShift.stock.length > 0 ? (
        <ShiftStockCard
          stock={activeShift.stock}
          pendingRestockCount={pendingRestocks.length}
        />
      ) : null}

      {latestRequest && requestStatus && latestRequest.status !== "RECEIVED" ? (
        <section className="card flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">
              Permintaan barang terakhir
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {latestRequest.branchName}, untuk{" "}
              {formatDate(`${latestRequest.neededDate}T12:00:00+07:00`)}
              {latestRequest.handleNote ? `. ${latestRequest.handleNote}` : ""}
            </p>
          </div>
          <Badge tone={requestStatus.tone} className="shrink-0">
            {requestStatus.label}
          </Badge>
        </section>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4">
        <StatCard
          label="Omzet hari ini"
          value={formatRupiah(data.today.totalSales)}
          className="col-span-2 sm:col-span-1"
          icon={<Coins className="size-4" />}
          accent="brand"
          hint={
            <span className="flex items-center gap-1">
              <TrendingUp className="size-3 text-leaf" />
              {data.today.totalTransactions} transaksi
            </span>
          }
        />
        <StatCard
          label="Transaksi"
          value={`${data.today.totalTransactions}`}
          icon={<ReceiptText className="size-4" />}
          accent="sun"
          hint={`${data.today.totalItemsSold} item terjual`}
        />
        <StatCard
          label="Omzet 7 hari"
          value={
            data.lastClosed?.incomplete
              ? "—"
              : formatRupiah(data.week.totalSales)
          }
          icon={<Banknote className="size-4" />}
          accent="leaf"
          hint={`${data.week.totalTransactions} transaksi`}
          className="hidden sm:block"
        />
        <StatCard
          label="Item minggu ini"
          value={`${data.week.totalItemsSold}`}
          icon={<Cookie className="size-4" />}
          accent="neutral"
          hint="produk terjual"
          className="sm:hidden"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.45fr_1fr] lg:gap-5">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
            <div>
              <h2 className="font-display text-base font-bold text-ink">
                Transaksi terakhir
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {activeShift ? activeShift.branch.name : "Belum ada shift aktif"}
              </p>
            </div>
            {activeShift ? (
              <Link
                href="/shift/pos"
                className="flex items-center gap-1 text-xs font-bold text-brand transition hover:text-brand-dark"
              >
                Buka kasir
                <ChevronRight className="size-3.5" />
              </Link>
            ) : null}
          </div>

          {recent.length > 0 ? (
            <div className="divide-y divide-line/70">
              {recent.map((transaction) => (
                <div
                  key={transaction.id}
                  className="flex items-center gap-3 px-4 py-3 transition hover:bg-[#fffaf3] sm:px-5"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#f7efe6] text-[#8b725d]">
                    <ReceiptText className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">
                      {transaction.items
                        .map((item) => `${item.productName} ×${item.quantity}`)
                        .join(", ") || "Transaksi"}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                      {formatTime(transaction.createdAt)}
                      <span className="size-0.5 rounded-full bg-muted/50" />
                      {transaction.invoiceNumber}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-bold text-ink">
                      {formatRupiah(transaction.total)}
                    </p>
                    <span className="mt-1 inline-flex rounded-full bg-[#f5ede4] px-2 py-0.5 text-xs font-bold text-[#816b59]">
                      {paymentLabel(transaction)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-4 sm:p-5">
              <EmptyState
                icon={<ReceiptText className="size-5" />}
                title={
                  activeShift
                    ? "Belum ada transaksi"
                    : "Transaksi muncul setelah shift dibuka"
                }
                description={
                  activeShift
                    ? "Transaksi pertamamu akan tampil di sini. Yuk, mulai dari produk yang paling laris."
                    : "Buka shift dulu untuk mulai mencatat setiap pesanan pelanggan."
                }
                action={
                  activeShift ? (
                    <Link
                      href="/shift/pos"
                      className={buttonClass({ variant: "secondary", size: "sm" })}
                    >
                      <ShoppingBasket className="size-3.5" />
                      Mulai transaksi
                    </Link>
                  ) : (
                    <Link
                      href="/shift/open"
                      className={buttonClass({ size: "sm" })}
                    >
                      Buka shift
                    </Link>
                  )
                }
              />
            </div>
          )}
        </section>

        <div className="space-y-4">
          {data.lastClosed ? (
            <section className="card p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-base font-bold text-ink">
                    Shift terakhir
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatDate(data.lastClosed.openedAt)}
                  </p>
                </div>
                <Badge
                  tone={
                    (data.lastClosed.cashDifference ?? 0) === 0 &&
                    !data.lastClosed.incomplete
                      ? "success"
                      : "warning"
                  }
                >
                  {data.lastClosed.incomplete
                    ? "Lupa ditutup"
                    : (data.lastClosed.cashDifference ?? 0) === 0
                      ? "Kas pas"
                      : "Ada selisih"}
                </Badge>
              </div>

              <div className="mt-4 rounded-2xl bg-[#fff7ee] p-3.5">
                <p className="text-xs font-semibold text-[#9b7e66]">
                  Omzet shift
                </p>
                <p className="mt-1 font-display text-2xl font-extrabold tracking-[-0.02em] text-ink">
                  {data.lastClosed.incomplete
                    ? "—"
                    : formatRupiah(data.lastClosed.totalSales)}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-white/80 px-2.5 py-2">
                    <p className="text-muted-foreground">Transaksi</p>
                    <p className="mt-0.5 font-bold text-ink">
                      {data.lastClosed.totalTransactions}×
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/80 px-2.5 py-2">
                    <p className="text-muted-foreground">Selisih kas</p>
                    <p
                      className={`mt-0.5 font-bold ${
                        (data.lastClosed.cashDifference ?? 0) === 0 &&
                        !data.lastClosed.incomplete
                          ? "text-leaf"
                          : "text-[#a0710a]"
                      }`}
                    >
                      {data.lastClosed.incomplete
                        ? "Belum diisi"
                        : formatRupiah(data.lastClosed.cashDifference ?? 0)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground">
                  <Store className="size-3.5 shrink-0" />
                  {data.lastClosed.branchName}
                </span>
                <Link
                  href={`/shifts/${data.lastClosed.id}`}
                  className="flex shrink-0 items-center gap-1 text-xs font-bold text-brand hover:text-brand-dark"
                >
                  Lihat ringkasan
                  <ChevronRight className="size-3.5" />
                </Link>
              </div>
            </section>
          ) : (
            <section className="card p-4 sm:p-5">
              <h2 className="font-display text-base font-bold text-ink">
                Persiapan hari ini
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Dua hal kecil sebelum mulai jualan.
              </p>
              <div className="mt-3.5 space-y-2.5">
                {[
                  "Hitung stok produk yang dibawa",
                  "Pastikan HP cukup daya untuk kasir",
                ].map((tip) => (
                  <div key={tip} className="flex items-start gap-2.5">
                    <CircleCheck className="mt-0.5 size-4 shrink-0 text-leaf" />
                    <p className="text-sm leading-relaxed text-[#6f5b4c]">
                      {tip}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="relative overflow-hidden rounded-3xl bg-sun p-4 sm:p-5">
            <div className="dotted-dark pointer-events-none absolute inset-0 opacity-25" />
            <div className="relative">
              <span className="inline-grid size-8 place-items-center rounded-xl bg-espresso text-sun">
                <Sparkles className="size-4" />
              </span>
              <p className="mt-3 font-display text-[15px] leading-snug font-bold text-espresso">
                Catat transaksi langsung setelah dibayar.
              </p>
              <p className="mt-1 text-sm leading-relaxed text-espresso/70">
                Lebih cepat dicatat, lebih kecil kemungkinan ada pesanan yang
                terlewat.
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
