import type { Metadata } from "next";
import Link from "next/link";
import { History, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { formatDateTime, formatRupiah } from "@/lib/format";
import {
  PERMISSION_META,
  ROLE_LABELS,
  type Permission,
  type Role,
} from "@/lib/permissions";
import { countAuditLogs, listRecentAuditLogs } from "@/queries";

export const metadata: Metadata = {
  title: "Audit log",
};

const ACTION_LABELS: Record<string, string> = {
  SALE_VOID: "Batalkan transaksi",
  SHIFT_REOPEN: "Buka kembali shift",
  SETTLEMENT_VERIFY: "Verifikasi setoran",
  SETTLEMENT_REOPEN: "Buka kembali setoran",
  EXPENSE_REVIEW_REOPEN: "Buka kembali pengeluaran",
  QRIS_REVIEW_REOPEN: "Buka kembali rekonsiliasi QRIS",
  EXPENSE_CANCEL: "Batalkan pengeluaran",
  SHIFT_CANCEL: "Batalkan shift",
  SHIFT_FORCE_CLOSE: "Tutup paksa shift",
  STAFF_CREATE: "Tambah akun staff",
  STAFF_UPDATE: "Ubah akun staff",
  STAFF_SESSIONS_REVOKE: "Cabut sesi staff",
  PRODUCT_CREATE: "Tambah produk",
  PRODUCT_UPDATE: "Ubah produk",
  BRANCH_CREATE: "Tambah cabang",
  BRANCH_UPDATE: "Ubah cabang",
  EXPENSE_CATEGORY_CREATE: "Tambah kategori pengeluaran",
  EXPENSE_CATEGORY_UPDATE: "Ubah kategori pengeluaran",
  PAYMENT_METHOD_CREATE: "Tambah metode pembayaran",
  PAYMENT_METHOD_UPDATE: "Ubah metode pembayaran",
  FINANCE_ENTRY_CREATE: "Catat transaksi keuangan",
  FINANCE_ENTRY_VOID: "Batalkan transaksi keuangan",
  ROLE_PERMISSION_UPDATE: "Ubah hak akses role",
  ROLE_PERMISSION_RESET: "Reset hak akses role",
  ALLOCATION_CREATE: "Buat alokasi stok",
  ALLOCATION_OVERRIDE: "Override alokasi stok",
  ALLOCATION_RESOLVE: "Selesaikan selisih alokasi",
  ALLOCATION_CANCEL: "Batalkan alokasi stok",
  ALLOCATION_FALLBACK: "Buka shift tanpa alokasi",
  RESTOCK_REQUEST_CREATE: "Minta restock",
  RESTOCK_REQUEST_REJECT: "Tolak request restock",
  RESTOCK_SEND: "Kirim restock",
  RESTOCK_CONFIRM: "Konfirmasi terima restock",
  TRANSACTION_PAYMENT_METHOD_CHANGE: "Ubah metode pembayaran (staff)",
  MASTER_REQUEST_CREATE: "Ajukan master baru",
  MASTER_REQUEST_APPROVE: "Setujui pengajuan master",
  MASTER_REQUEST_REJECT: "Tolak pengajuan master",
};

const ENTITY_LABELS: Record<string, string> = {
  SHIFT: "Shift",
  TRANSACTION: "Transaksi",
  EXPENSE: "Pengeluaran",
  STAFF: "Staff",
  PRODUCT: "Produk",
  BRANCH: "Cabang",
  EXPENSE_CATEGORY: "Kategori pengeluaran",
  PAYMENT_METHOD: "Metode pembayaran",
  FINANCE_ENTRY: "Catatan keuangan",
  ROLE_PERMISSION: "Hak akses role",
  STOCK_ALLOCATION: "Alokasi stok",
  RESTOCK_REQUEST: "Request restock",
  MASTER_REQUEST: "Pengajuan master",
};

function entityHref(entityType: string, entityId: string) {
  if (entityType === "SHIFT") return `/shifts/${entityId}`;
  if (entityType === "TRANSACTION") {
    return `/admin/laporan/transaksi/${entityId}`;
  }
  if (entityType === "STAFF") return "/admin/staff";
  if (entityType === "PRODUCT") return "/admin/produk";
  if (entityType === "BRANCH") return "/admin/cabang";
  if (entityType === "EXPENSE_CATEGORY") return "/admin/kategori-pengeluaran";
  if (entityType === "PAYMENT_METHOD") return "/admin/metode-pembayaran";
  if (entityType === "FINANCE_ENTRY") return "/admin/keuangan/buku-kas";
  if (entityType === "ROLE_PERMISSION") return "/admin/role";
  if (entityType === "STOCK_ALLOCATION") return "/admin/alokasi-stok";
  if (entityType === "RESTOCK_REQUEST") return "/admin/alokasi-stok";
  if (entityType === "MASTER_REQUEST") return "/admin/persetujuan/master";
  return null;
}

const FIELD_LABELS: Record<string, string> = {
  status: "Status shift",
  settlementStatus: "Status setoran",
  closedAt: "Waktu tutup",
  closingCash: "Kas dihitung",
  expectedCash: "Kas seharusnya",
  cashDifference: "Selisih kas",
  actualSettlement: "Setoran aktual",
  settledAt: "Waktu verifikasi",
  settlementNote: "Catatan setoran",
  voidedAt: "Waktu dibatalkan",
  restoredItems: "Item stok dikembalikan",
  qrisStatus: "Status QRIS",
  qrisReference: "Referensi QRIS",
  qrisReviewedAt: "Waktu rekonsiliasi",
  qrisReviewNote: "Catatan QRIS",
  qrisReopenedAt: "Waktu QRIS dibuka",
  qrisReopenCount: "Jumlah reopen QRIS",
  reviewReopenedAt: "Waktu pengeluaran dibuka",
  reviewReopenCount: "Jumlah reopen pengeluaran",
  cancelReason: "Alasan pembatalan",
  cancelledAt: "Waktu dibatalkan",
  settlementReopenedAt: "Waktu setoran dibuka",
  settlementReopenCount: "Jumlah reopen setoran",
  reopenedAt: "Waktu shift dibuka",
  reopenCount: "Jumlah reopen shift",
  forceClosedAt: "Waktu tutup paksa",
  forceCloseReason: "Alasan tutup paksa",
  reason: "Alasan",
  name: "Nama",
  username: "Username",
  email: "Email",
  phone: "No. HP",
  isActive: "Status aktif",
  category: "Kategori",
  sellPrice: "Harga jual",
  hpp: "HPP",
  entryDate: "Tanggal transaksi",
  paymentMethod: "Metode bayar",
  description: "Keterangan",
  note: "Catatan",
  voidReason: "Alasan pembatalan",
  address: "Alamat",
  maxAmount: "Batas nominal",
  sortOrder: "Urutan",
  sessionVersion: "Versi sesi",
  passwordChanged: "Password diubah",
  role: "Role",
  permissions: "Hak akses",
  restockedQty: "Qty restock",
  wasteQty: "Waste",
  physicalStock: "Retur fisik",
  discrepancyNote: "Catatan selisih",
  handleNote: "Catatan admin",
  allocationId: "Alokasi",
  type: "Tipe",
  createdEntityId: "ID master dibuat",
};

/** Field nominal ditampilkan sebagai rupiah agar diff audit mudah dibaca. */
const MONEY_FIELDS = new Set([
  "openingCash",
  "closingCash",
  "expectedCash",
  "cashDifference",
  "actualSettlement",
  "sellPrice",
  "hpp",
  "maxAmount",
  "amount",
  "total",
  "cashReceived",
  "changeAmount",
  "unitPrice",
  "subtotal",
]);

function formatValue(field: string, value: unknown) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "ya" : "tidak";
  if (Array.isArray(value)) {
    if (value.length === 0) return "—";
    return value
      .map((item) =>
        typeof item === "string" && item in PERMISSION_META
          ? PERMISSION_META[item as Permission].label
          : String(item),
      )
      .join(", ");
  }
  if (typeof value === "object") return "data tersimpan";
  if (field === "role" && typeof value === "string" && value in ROLE_LABELS) {
    return ROLE_LABELS[value as Role];
  }
  if (MONEY_FIELDS.has(field) && typeof value === "number") {
    return formatRupiah(value);
  }
  return String(value);
}

function changedFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((key) => {
    if (
      key === "stock" ||
      key === "totals" ||
      key === "items" ||
      key === "physicalStockCleared" ||
      key === "reopenedById" ||
      key === "settledById" ||
      key === "settlementReopenedById" ||
      key === "voidedById" ||
      key === "qrisReviewedById" ||
      key === "qrisReopenedById" ||
      key === "reviewedById" ||
      key === "reviewReopenedById" ||
      key === "cancelledById" ||
      key === "forceClosedById" ||
      key === "reason"
    ) {
      return false;
    }
    return JSON.stringify(before[key]) !== JSON.stringify(after[key]);
  });
}

export default async function AuditLogPage() {
  await requirePermission("audit:view");
  const [rows, total] = await Promise.all([
    listRecentAuditLogs(),
    countAuditLogs(),
  ]);

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Sistem"
        title="Audit log"
        description="Jejak aksi sensitif: siapa yang melakukan, kapan, alasannya, dan nilai sebelum/sesudah. Data tidak bisa diubah dari halaman ini."
        actions={
          <Badge tone="neutral" className="px-2.5 py-1 text-xs">
            <ShieldCheck className="size-3.5" />
            {total} aktivitas
          </Badge>
        }
      />

      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-line/80 px-4 py-3.5 sm:px-5">
          <History className="size-4 text-brand" />
          <h2 className="font-display text-base font-bold text-ink">
            {Math.min(rows.length, 100)} aktivitas terbaru
          </h2>
        </div>

        {rows.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<History className="size-5" />}
              title="Belum ada aktivitas"
              description="Audit log terisi saat admin mengubah data master/akun atau melakukan reversal seperti membuka kembali shift."
            />
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {rows.map((row) => {
              const fields = changedFields(row.before, row.after);
              const href = entityHref(row.entityType, row.entityId);
              return (
                <li key={row.id} className="px-4 py-4 sm:px-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-ink">
                        {ACTION_LABELS[row.action] ?? row.action}
                        <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                          {ENTITY_LABELS[row.entityType] ?? row.entityType}
                        </Badge>
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatDateTime(row.createdAt)} ·{" "}
                        {row.actorName ?? "Sistem"} ·{" "}
                        {href ? (
                          <Link
                            href={href}
                            className="font-semibold hover:text-brand hover:underline"
                          >
                            {row.entityId.slice(0, 8)}
                          </Link>
                        ) : (
                          <span className="font-semibold">
                            {row.entityId.slice(0, 8)}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <p className="mt-2 rounded-xl bg-[#f8f1e8] px-3 py-2 text-sm leading-relaxed text-[#6f5b4c]">
                    <span className="font-semibold text-ink">Alasan:</span>{" "}
                    {row.reason}
                  </p>

                  {fields.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {fields.slice(0, 6).map((field) => (
                        <span
                          key={field}
                          className="rounded-lg border border-line/80 bg-white px-2 py-1 text-xs text-muted-foreground"
                        >
                          <span className="font-semibold text-ink">
                            {FIELD_LABELS[field] ?? field}
                          </span>
                          : {formatValue(field, row.before[field])} →{" "}
                          {formatValue(field, row.after[field])}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
