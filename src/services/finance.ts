import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db, type DbExecutor } from "@/db";
import { branches, businessUnits, financeEntries } from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import type { financeEntrySchema } from "@/lib/validation";
import {
  getProfitLossByBranch,
  getProfitLossSummary,
  listFinanceEntries,
  type FinanceFilters,
} from "@/queries/finance";
import { csvCell, MAX_EXPORT_ROWS } from "./reports";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
  requireReversalReason,
} from "./audit";
import { ServiceError } from "./errors";

type FinanceEntryInput = z.infer<typeof financeEntrySchema>;

/** Ubah tanggal `YYYY-MM-DD` menjadi tengah hari WIB agar tanggal tidak bergeser. */
function entryDateFrom(key: string) {
  return new Date(`${key}T12:00:00+07:00`);
}

function auditSnapshot(row: {
  entryDate: Date;
  type: string;
  category: string;
  branchId: string | null;
  businessUnitId: string | null;
  paymentMethod: string;
  amount: number;
  description: string;
  note: string | null;
  status: string;
  voidedAt: Date | null;
  voidReason: string | null;
}) {
  return {
    entryDate: row.entryDate.toISOString(),
    type: row.type,
    category: row.category,
    branchId: row.branchId,
    businessUnitId: row.businessUnitId,
    paymentMethod: row.paymentMethod,
    amount: row.amount,
    description: row.description,
    note: row.note,
    status: row.status,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
  };
}

/**
 * Tentukan unit usaha catatan: cabang (bila dipilih) selalu menang, lalu unit
 * usaha eksplisit untuk catatan Pusat / Umum, atau `null` untuk lintas usaha.
 */
async function resolveBusinessUnitId(
  executor: DbExecutor,
  input: FinanceEntryInput,
) {
  if (input.branchId) {
    const [branch] = await executor
      .select({ businessUnitId: branches.businessUnitId })
      .from(branches)
      .where(eq(branches.id, input.branchId))
      .limit(1);
    if (!branch) {
      throw new ServiceError("Cabang tidak ditemukan.", 404, {
        branchId: "Cabang tidak ditemukan",
      });
    }
    return branch.businessUnitId;
  }

  if (!input.businessUnitId) return null;

  const [unit] = await executor
    .select({ id: businessUnits.id })
    .from(businessUnits)
    .where(eq(businessUnits.id, input.businessUnitId))
    .limit(1);
  if (!unit) {
    throw new ServiceError("Unit usaha tidak ditemukan.", 400, {
      businessUnitId: "Pilih unit usaha yang valid",
    });
  }
  return unit.id;
}

/** Catat pemasukan/pengeluaran umum beserta audit log dalam satu transaksi. */
export async function createFinanceEntry(
  input: FinanceEntryInput,
  actorId: string,
) {
  return db.transaction(async (tx) => {
    const businessUnitId = await resolveBusinessUnitId(tx, input);
    const [entry] = await tx
      .insert(financeEntries)
      .values({
        entryDate: entryDateFrom(input.entryDate ?? jakartaDateKey()),
        type: input.type,
        category: input.category,
        branchId: input.branchId ?? null,
        businessUnitId,
        paymentMethod: input.paymentMethod,
        amount: input.amount,
        description: input.description,
        note: input.note ?? null,
        createdById: actorId,
      })
      .returning();

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.FINANCE_ENTRY_CREATE,
        entityType: AUDIT_ENTITY_TYPES.FINANCE_ENTRY,
        entityId: entry.id,
        reason: "Catat transaksi keuangan",
        before: {},
        after: auditSnapshot(entry),
      },
      tx,
    );

    return entry;
  });
}

/**
 * Batalkan catatan keuangan (ACTIVE → VOID). Nominal tetap tersimpan untuk
 * histori; laporan hanya menghitung catatan ACTIVE.
 */
export async function voidFinanceEntry(
  id: string,
  actorId: string,
  reason: string,
) {
  const voidReason = requireReversalReason(reason);

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(financeEntries)
      .where(eq(financeEntries.id, id))
      .for("update")
      .limit(1);

    if (!existing) {
      throw new ServiceError("Catatan keuangan tidak ditemukan.", 404);
    }
    if (existing.status === "VOID") {
      throw new ServiceError(
        "Catatan keuangan sudah dibatalkan.",
        409,
        { status: "Catatan ini sudah berstatus VOID" },
      );
    }

    const voidedAt = new Date();
    const [entry] = await tx
      .update(financeEntries)
      .set({
        status: "VOID",
        voidedAt,
        voidedById: actorId,
        voidReason,
        updatedAt: voidedAt,
      })
      .where(eq(financeEntries.id, id))
      .returning();

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.FINANCE_ENTRY_VOID,
        entityType: AUDIT_ENTITY_TYPES.FINANCE_ENTRY,
        entityId: id,
        reason: voidReason,
        before: auditSnapshot(existing),
        after: auditSnapshot(entry),
      },
      tx,
    );

    return entry;
  });
}

export const FINANCE_EXPORT_TYPES = ["profit-loss", "entries"] as const;
export type FinanceExportType = (typeof FINANCE_EXPORT_TYPES)[number];

function csvLine(cells: (string | number | null)[]) {
  return cells.map(csvCell).join(",");
}

function csvFile(name: string, from: string, to: string, lines: string[]) {
  return {
    filename: `cibom-${name}-${from}_${to}.csv`,
    content: `\uFEFF${lines.join("\r\n")}`,
  };
}

/** CSV laba rugi kasar atau buku kas, dengan BOM & proteksi formula injection. */
export async function buildFinanceExportCsv(
  type: FinanceExportType,
  filters: FinanceFilters,
) {
  if (type === "profit-loss") {
    const [summary, branchRows] = await Promise.all([
      getProfitLossSummary(filters),
      getProfitLossByBranch(filters),
    ]);
    const lines = [
      csvLine(["Laba rugi", ""]),
      csvLine(["Dari", filters.fromKey]),
      csvLine(["Sampai", filters.toKey]),
      csvLine(["Omzet penjualan", summary.omzet]),
      csvLine(["Total HPP", summary.totalHpp]),
      csvLine(["Laba kotor", summary.grossProfit]),
      csvLine(["Margin kotor (%)", summary.grossMarginPct.toFixed(1)]),
      csvLine(["Pengeluaran shift (disetujui)", summary.shiftExpenses]),
      csvLine(["Pengeluaran umum", summary.generalExpenses]),
      csvLine(["Barang pendukung keluar gudang", summary.supplyExpenses]),
      csvLine(["Uang laci kurang", summary.cashShortage]),
      csvLine(["Barang rusak (harga modal)", summary.wasteCost]),
      csvLine(["Barang hilang (harga modal)", summary.missingStockCost]),
      csvLine(["Biaya QRIS & aplikasi", summary.paymentFees]),
      csvLine(["Total biaya", summary.totalExpenses]),
      csvLine([
        "Belanja barang (tidak termasuk biaya, masih menjadi stok)",
        summary.stockPurchases,
      ]),
      csvLine(["Pemasukan lain", summary.otherIncome]),
      csvLine(["Laba bersih", summary.netProfit]),
      csvLine(["Margin bersih (%)", summary.netMarginPct.toFixed(1)]),
      csvLine(["Uang laci lebih (tidak dihitung laba)", summary.cashOverage]),
      csvLine(["Pengeluaran menunggu persetujuan", summary.pendingExpenses]),
      csvLine(["Shift belum diverifikasi", summary.unverifiedShiftCount]),
      csvLine(["Qty terjual tanpa HPP", summary.zeroHppQty]),
      csvLine(["Produk unik tanpa HPP", summary.zeroHppProductCount]),
      "",
      csvLine(["Per cabang", ""]),
      csvLine([
        "Cabang",
        "Penjualan",
        "Modal barang",
        "Untung jualan",
        "Pengeluaran",
        "Hilang & rusak",
        "Pemasukan lain",
        "Laba bersih",
        "Transaksi",
      ]),
      ...branchRows.map((row) =>
        csvLine([
          row.branchName,
          row.omzet,
          row.totalHpp,
          row.grossProfit,
          row.expenses,
          row.losses,
          row.otherIncome,
          row.netProfit,
          row.transactionCount,
        ]),
      ),
      "",
      csvLine(["Laba kotor per produk", ""]),
      csvLine([
        "Produk",
        "Qty terjual",
        "Omzet",
        "Total HPP",
        "Laba kotor",
        "Margin (%)",
        "Ada HPP 0",
      ]),
      ...summary.products.map((product) =>
        csvLine([
          product.productName,
          product.qtySold,
          product.omzet,
          product.totalHpp,
          product.grossProfit,
          product.marginPct.toFixed(1),
          product.hasZeroHpp ? "ya" : "tidak",
        ]),
      ),
      "",
      csvLine(["Ringkasan biaya per kategori", ""]),
      csvLine(["Kategori", "Sumber", "Nominal"]),
      ...summary.expenseCategories.map((category) =>
        csvLine([category.categoryName, category.source, category.amount]),
      ),
    ];
    return csvFile("laba-rugi", filters.fromKey, filters.toKey, lines);
  }

  const list = await listFinanceEntries({
    ...filters,
    page: 1,
    pageSize: MAX_EXPORT_ROWS,
    maxPageSize: MAX_EXPORT_ROWS,
  });
  if (list.total > MAX_EXPORT_ROWS) {
    throw new ServiceError(
      "Maksimal 10.000 baris per ekspor. Persempit rentang tanggal atau filter.",
      400,
    );
  }

  const lines = [
    csvLine([
      "Tanggal",
      "Tipe",
      "Kategori",
      "Unit usaha",
      "Cabang",
      "Metode",
      "Nominal",
      "Status",
      "Keterangan",
      "Catatan",
      "Dibuat oleh",
      "Dibatalkan oleh",
      "Waktu void",
      "Alasan void",
    ]),
    ...list.rows.map((entry) =>
      csvLine([
        entry.entryDate.slice(0, 10),
        entry.type === "INCOME" ? "Pemasukan" : "Pengeluaran",
        entry.category,
        entry.businessUnitName ?? "Pusat / Umum",
        entry.branchName ?? "Pusat / Umum",
        entry.paymentMethod,
        entry.amount,
        entry.status,
        entry.description,
        entry.note,
        entry.createdByName,
        entry.voidedByName,
        entry.voidedAt,
        entry.voidReason,
      ]),
    ),
  ];
  return csvFile("buku-kas", filters.fromKey, filters.toKey, lines);
}
