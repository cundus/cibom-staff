import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { BusinessUnitFilter } from "@/components/business-unit-filter";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermissions } from "@/lib/auth";
import { cn } from "@/lib/format";
import { isUuid } from "@/lib/validation";
import { listBusinessUnits } from "@/queries/business-units";
import { listMasterRequests } from "@/queries/master-requests";
import { MasterRequestManager } from "./master-request-manager";

export const metadata: Metadata = {
  title: "Pengajuan master",
};

type RawParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const TYPE_FILTERS = [
  { label: "Semua", param: null, value: undefined },
  { label: "Produk", param: "produk", value: "PRODUCT" },
  { label: "Cabang", param: "cabang", value: "BRANCH" },
] as const;

function hrefWith(
  params: RawParams,
  patch: Record<string, string | null>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key in patch || value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      search.append(key, item);
    }
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return query ? `/admin/persetujuan/master?${query}` : "/admin/persetujuan/master";
}

export default async function MasterRequestPage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  await requirePermissions(["approvals:manage", "master:manage"]);

  const params = await searchParams;
  const tab = first(params.status) === "riwayat" ? "history" : "pending";
  const typeParam = first(params.type);
  const typeFilter = TYPE_FILTERS.find((filter) => filter.param === typeParam);
  const rawBusinessUnitId = first(params.businessUnitId);
  const businessUnitId = isUuid(rawBusinessUnitId)
    ? rawBusinessUnitId
    : undefined;

  const [all, businessUnits] = await Promise.all([
    listMasterRequests({ type: typeFilter?.value, businessUnitId }),
    listBusinessUnits(),
  ]);
  const pending = all
    .filter((request) => request.status === "PENDING")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const history = all.filter((request) => request.status !== "PENDING");

  const rows = tab === "pending" ? pending : history;

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Persetujuan"
        title="Pengajuan master"
        description="Produk dan cabang baru yang diajukan staff menunggu keputusan. Setujui untuk membuat data master resmi (harga jual & HPP boleh dikoreksi), atau tolak dengan alasan yang jelas."
        actions={
          <Badge tone={pending.length > 0 ? "warning" : "neutral"} className="px-2.5 py-1 text-xs">
            <ClipboardList className="size-3.5" />
            {pending.length} menunggu
          </Badge>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex rounded-full border border-line bg-white p-0.5">
          {[
            { label: "Menunggu", value: "pending", param: null },
            { label: "Riwayat", value: "history", param: "riwayat" },
          ].map((item) => {
            const active = tab === item.value;
            return (
              <Link
                key={item.value}
                href={hrefWith(params, { status: item.param, type: typeParam ?? null })}
                scroll={false}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-semibold transition sm:min-h-10",
                  active
                    ? "bg-espresso text-white"
                    : "text-muted-foreground hover:text-ink",
                )}
              >
                {item.label}
                {item.value === "pending" && pending.length > 0 ? (
                  <span className="ml-1.5 rounded-full bg-white/20 px-1.5 text-xs">
                    {pending.length}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2">
          {TYPE_FILTERS.map((filter) => {
            const active = (typeFilter?.param ?? null) === filter.param;
            return (
              <Link
                key={filter.label}
                href={hrefWith(params, {
                  type: filter.param,
                  status: tab === "history" ? "riwayat" : null,
                })}
                scroll={false}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-full border px-3.5 text-sm font-semibold transition sm:min-h-9",
                  active
                    ? "border-brand bg-brand-soft text-brand-dark"
                    : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
                )}
              >
                {filter.label}
              </Link>
            );
          })}
          <BusinessUnitFilter
            options={businessUnits}
            value={businessUnitId}
            className="min-h-11 sm:min-h-9"
          />
        </div>
      </div>

      <MasterRequestManager
        requests={rows}
        mode={tab}
        businessUnits={businessUnits}
      />
    </div>
  );
}
