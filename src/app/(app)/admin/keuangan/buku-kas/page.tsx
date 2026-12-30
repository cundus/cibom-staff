import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Wallet } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import {
  FinanceExportLink,
  FinanceFilterBar,
  FinanceShell,
} from "@/components/finance-page";
import { ReversalAction } from "@/components/reversal-dialog";
import { ReversalBadge } from "@/components/reversal-badge";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import {
  parseTableParams,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatDate, formatRupiah } from "@/lib/format";
import { parseReportFilters } from "@/lib/report-filters";
import {
  listFinanceEntries,
  type FinanceEntryRow,
  type FinanceEntryStatus,
  type FinanceEntryType,
} from "@/queries";
import {
  getCachedAllBranchOptions,
  getCachedBusinessUnits,
} from "@/queries/master-cache";
import { cn } from "@/lib/utils";
import { FinanceEntriesManager } from "./finance-entries-manager";

export const metadata: Metadata = {
  title: "Buku kas umum",
};

const PATHNAME = "/admin/keuangan/buku-kas";

const PAYMENT_LABELS = {
  CASH: "Tunai",
  TRANSFER: "Transfer",
  QRIS: "QRIS",
} as const;

const columns: DataTableColumn<FinanceEntryRow>[] = [
  {
    id: "date",
    header: "Tanggal",
    cell: (entry) => (
      <div className="min-w-0">
        <p className="font-semibold">{formatDate(entry.entryDate)}</p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {entry.createdByName ?? "Sistem"}
        </p>
      </div>
    ),
  },
  {
    id: "description",
    header: "Keterangan",
    cell: (entry) => (
      <div className="min-w-0">
        <p className="font-semibold break-words">{entry.description}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          <Badge tone="neutral" className="px-1.5 py-0.5 text-xs">
            {entry.category}
          </Badge>
          <Badge tone="brand" className="px-1.5 py-0.5 text-xs">
            {entry.businessUnitName ?? "Umum"}
          </Badge>
          <span>{entry.branchName ?? "Pusat / Umum"}</span>
          <span>· {PAYMENT_LABELS[entry.paymentMethod]}</span>
        </p>
        {entry.status === "VOID" && entry.voidReason ? (
          <p className="mt-0.5 text-xs text-berry">Dibatalkan: {entry.voidReason}</p>
        ) : null}
        {entry.note ? (
          <p className="mt-0.5 text-xs text-muted-foreground">{entry.note}</p>
        ) : null}
      </div>
    ),
  },
  {
    id: "type",
    header: "Tipe",
    align: "center",
    hideBelow: "sm",
    cell: (entry) => (
      <Badge
        tone={entry.type === "INCOME" ? "success" : "neutral"}
        className="px-1.5 py-0.5 text-xs"
      >
        {entry.type === "INCOME" ? "Pemasukan" : "Pengeluaran"}
      </Badge>
    ),
  },
  {
    id: "amount",
    header: "Nominal",
    align: "right",
    cell: (entry) => (
      <span
        className={cn(
          "font-bold",
          entry.status === "VOID"
            ? "text-muted-foreground line-through"
            : entry.type === "INCOME"
              ? "text-leaf"
              : "text-berry",
        )}
      >
        {entry.type === "INCOME" ? "+" : "−"}
        {formatRupiah(entry.amount)}
      </span>
    ),
  },
  {
    id: "status",
    header: "Status",
    align: "center",
    hideBelow: "md",
    cell: (entry) =>
      entry.status === "VOID" ? (
        <ReversalBadge kind="cancelled" className="px-1.5 py-0.5 text-xs" />
      ) : (
        <Badge tone="success" className="px-1.5 py-0.5 text-xs">
          Aktif
        </Badge>
      ),
  },
  {
    id: "actions",
    header: "",
    align: "right",
    className: "relative z-10",
    cell: (entry) =>
      entry.status === "VOID" ? null : (
        <ReversalAction
          triggerLabel="Batalkan"
          triggerVariant="ghost"
          triggerSize="xs"
          triggerClassName="text-berry hover:bg-berry-soft"
          title="Batalkan catatan keuangan"
          description={`${entry.description} senilai ${formatRupiah(entry.amount)} akan dibatalkan.`}
          impact={[
            { label: "Nominal", value: formatRupiah(entry.amount), tone: "danger" },
            { label: "Status", value: "ACTIVE → VOID" },
          ]}
          warning="Catatan tetap tersimpan untuk histori, tetapi tidak lagi dihitung di laba rugi dan arus kas."
          warningTone="danger"
          reasonLabel="Alasan pembatalan"
          reasonPlaceholder="mis. Salah input nominal atau transaksi ganda"
          confirmLabel="Batalkan"
          actionTone="danger"
          endpoint={`/api/admin/finance/entries/${entry.id}/void`}
          method="POST"
          successMessage="Catatan keuangan dibatalkan."
        />
      ),
  },
];

const TYPE_TABS: { label: string; value: FinanceEntryType | null }[] = [
  { label: "Semua", value: null },
  { label: "Pemasukan", value: "INCOME" },
  { label: "Pengeluaran", value: "EXPENSE" },
];

const STATUS_TABS: { label: string; value: FinanceEntryStatus | null }[] = [
  { label: "Semua", value: null },
  { label: "Aktif", value: "ACTIVE" },
  { label: "Dibatalkan", value: "VOID" },
];

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function FinanceEntriesPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("finance:view");
  const canManage = hasPermission(
    user.role,
    "finance:manage",
    user.permissions,
  );
  const params = await searchParams;
  const { filters, today, rangeWarning } = parseReportFilters(params);
  const rawType = firstValue(params.type);
  const rawStatus = firstValue(params.status);
  const type: FinanceEntryType | undefined =
    rawType === "INCOME" || rawType === "EXPENSE" ? rawType : undefined;
  const status: FinanceEntryStatus | undefined =
    rawStatus === "ACTIVE" || rawStatus === "VOID" ? rawStatus : undefined;
  const state = parseTableParams(params, {
    sortKeys: [],
    pageSizes: [10, 20, 50, 100],
    defaultPageSize: 20,
  });
  const [list, branchOptions, businessUnitOptions] = await Promise.all([
    listFinanceEntries({
      ...filters,
      type,
      status,
      page: state.page,
      pageSize: state.pageSize,
    }),
    getCachedAllBranchOptions(),
    getCachedBusinessUnits(),
  ]);

  const filterHref = (patch: Record<string, string | null>) =>
    tableHref(PATHNAME, params, { ...patch, page: null });
  const extraParams = {
    type,
    status,
  };

  return (
    <FinanceShell
      pathname={PATHNAME}
      filters={filters}
      extraParams={extraParams}
    >
      <PageHeader
        eyebrow="Keuangan"
        title="Buku kas umum"
        description="Catatan di luar shift, misalnya gaji bulanan dan sewa. Uang harian tercatat di shift, dan belanja bahan masuk otomatis dari Belanja barang."
        actions={
          <div className="flex flex-wrap gap-2">
            <FinanceEntriesManager
              today={today}
              branchOptions={branchOptions}
              businessUnitOptions={businessUnitOptions}
              canManage={canManage}
            />
            <FinanceExportLink type="entries" filters={filters} />
          </div>
        }
      />

      <FinanceFilterBar
        pathname={PATHNAME}
        filters={filters}
        today={today}
        rangeWarning={rangeWarning}
        branchOptions={branchOptions}
        businessUnitOptions={businessUnitOptions}
        extraParams={extraParams}
      />

      <section className="grid gap-3 sm:grid-cols-2">
        <StatCard
          label="Total pemasukan aktif"
          value={formatRupiah(list.incomeTotal)}
          icon={<ArrowDownLeft className="size-4" />}
          accent="leaf"
          hint="Catatan berstatus ACTIVE pada filter tanggal, unit usaha & cabang."
        />
        <StatCard
          label="Total pengeluaran aktif"
          value={formatRupiah(list.expenseTotal)}
          icon={<ArrowUpRight className="size-4" />}
          accent="sun"
          hint="Catatan berstatus ACTIVE pada filter tanggal, unit usaha & cabang."
        />
      </section>

      <DataTable
        title="Daftar transaksi"
        description={`${list.total} catatan · halaman ${list.page} dari ${list.pageCount}`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex rounded-full border border-line bg-white p-0.5">
              {TYPE_TABS.map((tab) => {
                const active = (type ?? null) === tab.value;
                return (
                  <Link
                    key={tab.label}
                    href={filterHref({ type: tab.value })}
                    scroll={false}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "inline-flex min-h-9 items-center rounded-full px-3 py-1.5 text-xs font-semibold transition",
                      active
                        ? "bg-espresso text-white"
                        : "text-muted-foreground hover:text-ink",
                    )}
                  >
                    {tab.label}
                  </Link>
                );
              })}
            </div>
            <div className="flex rounded-full border border-line bg-white p-0.5">
              {STATUS_TABS.map((tab) => {
                const active = (status ?? null) === tab.value;
                return (
                  <Link
                    key={tab.label}
                    href={filterHref({ status: tab.value })}
                    scroll={false}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "inline-flex min-h-9 items-center rounded-full px-3 py-1.5 text-xs font-semibold transition",
                      active
                        ? "bg-espresso text-white"
                        : "text-muted-foreground hover:text-ink",
                    )}
                  >
                    {tab.label}
                  </Link>
                );
              })}
            </div>
          </div>
        }
        columns={canManage ? columns : columns.filter((column) => column.id !== "actions")}
        rows={list.rows}
        total={list.total}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(entry) => entry.id}
        showPageSize
        empty={{
          icon: <Wallet className="size-5" />,
          title: "Belum ada catatan",
          description:
            "Catat pemasukan atau pengeluaran umum agar laba rugi dan arus kas lebih lengkap.",
        }}
      />
    </FinanceShell>
  );
}
