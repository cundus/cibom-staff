import type { Metadata } from "next";
import { PackageOpen } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import {
  RecordKitchenUsageButton,
  VoidKitchenUsageButton,
} from "@/components/kitchen-usage";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { parseTableParams, type RawSearchParams } from "@/lib/data-table";
import { formatDateTime, formatNumber } from "@/lib/format";
import { formatPackQty } from "@/lib/inventory";
import { hasPermission } from "@/lib/permissions";
import {
  listKitchenMaterials,
  listKitchenUsages,
  type KitchenUsageRow,
} from "@/queries/kitchen-requests";

export const metadata: Metadata = {
  title: "Barang dipakai dapur",
};

const PATHNAME = "/produksi/permintaan";

export default async function KitchenUsagePage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("production:view");
  const params = await searchParams;
  const canOperate = hasPermission(
    user.role,
    "production:operate",
    user.permissions,
  );
  const tableState = parseTableParams(params, {
    sortKeys: ["createdAt"] as const,
    defaultSort: { key: "createdAt", dir: "desc" },
  });
  const [usages, materials] = await Promise.all([
    listKitchenUsages(tableState),
    listKitchenMaterials(),
  ]);

  const columns: DataTableColumn<KitchenUsageRow>[] = [
    {
      id: "items",
      header: "Barang",
      className: "whitespace-normal",
      cell: (row) => (
        <ul className="space-y-1">
          {row.items.map((item) => (
            <li key={item.rawMaterialId}>
              {item.name}{" "}
              <span className="font-semibold">{formatPackQty(item.qty, item)}</span>
            </li>
          ))}
        </ul>
      ),
    },
    {
      id: "createdAt",
      header: "Dicatat",
      sortKey: "createdAt",
      className: "whitespace-normal",
      cell: (row) => (
        <div className="text-xs leading-relaxed text-muted-foreground">
          <p className="text-sm font-semibold text-ink">
            {row.recordedByName ?? "Akun dihapus"}
          </p>
          <p>{formatDateTime(row.createdAt)}</p>
          {row.note ? <p>{row.note}</p> : null}
        </div>
      ),
    },
    {
      id: "actions",
      header: "",
      align: "right",
      className: "whitespace-normal",
      cell: (row) =>
        row.status === "VOID" ? (
          <div className="text-xs text-muted-foreground">
            <Badge tone="neutral">Dibatalkan</Badge>
            <p className="mt-1">
              {row.voidedByName ?? "Akun dihapus"}: {row.voidReason}
            </p>
          </div>
        ) : canOperate ? (
          <VoidKitchenUsageButton usageId={row.id} />
        ) : null,
    },
  ];

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Produksi"
        title="Barang dipakai dapur"
        description="Untuk gas, minyak, plastik, dan barang lain di luar adonan. Bahan adonan tidak perlu dicatat di sini karena sudah terpotong saat Catat produksi."
      />
      {canOperate ? <RecordKitchenUsageButton materials={materials} /> : null}
      <DataTable
        title="Riwayat"
        description={`${formatNumber(usages.total)} catatan`}
        columns={columns}
        rows={usages.rows}
        total={usages.total}
        state={tableState}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(row) => row.id}
        search={{ placeholder: "Cari barang, petugas, atau catatan" }}
        empty={{
          icon: <PackageOpen className="size-5" />,
          title: "Belum ada catatan",
          description: "Barang yang dipakai dapur akan tampil di sini.",
        }}
      />
    </div>
  );
}
