import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  businessUnits,
  productionBatches,
  products,
  rawMaterials,
  restockMaterialItems,
  shiftStock,
  shifts,
  stockAllocationItems,
  stockAllocations,
  users,
} from "@/db/schema";

export type AllocationStatus =
  (typeof stockAllocations.status.enumValues)[number];
export type AllocationType = (typeof stockAllocations.type.enumValues)[number];

export type AllocationListFilters = {
  /** Tanggal `YYYY-MM-DD` Asia/Jakarta; kosong berarti semua tanggal. */
  date?: string;
  status?: AllocationStatus;
  branchId?: string;
  staffId?: string;
};

/**
 * Daftar alokasi untuk halaman admin (H04). Ringkas: jumlah item & total qty
 * cukup untuk tabel; rincian item diambil lewat {@link getAllocationDetail}.
 */
export async function listAllocationsForAdmin(
  filters: AllocationListFilters = {},
) {
  const clauses: SQL[] = [];
  if (filters.date) {
    clauses.push(eq(stockAllocations.allocationDate, filters.date));
  }
  if (filters.status) {
    clauses.push(eq(stockAllocations.status, filters.status));
  }
  if (filters.branchId) {
    clauses.push(eq(stockAllocations.branchId, filters.branchId));
  }
  if (filters.staffId) {
    clauses.push(eq(stockAllocations.staffId, filters.staffId));
  }

  const rows = await db
    .select({
      id: stockAllocations.id,
      allocationDate: stockAllocations.allocationDate,
      type: stockAllocations.type,
      status: stockAllocations.status,
      branchId: stockAllocations.branchId,
      branchName: branches.name,
      staffId: stockAllocations.staffId,
      staffName: users.name,
      shiftId: stockAllocations.shiftId,
      shiftStatus: shifts.status,
      note: stockAllocations.note,
      discrepancyNote: stockAllocations.discrepancyNote,
      resolveNote: stockAllocations.resolveNote,
      createdById: stockAllocations.createdById,
      createdByName: sql<string | null>`(
        select ${users.name} from ${users}
        where ${users.id} = ${stockAllocations.createdById}
      )`,
      receivedAt: stockAllocations.receivedAt,
      resolvedAt: stockAllocations.resolvedAt,
      createdAt: stockAllocations.createdAt,
      itemCount: sql<number>`(
        select count(*) from ${stockAllocationItems}
        where ${stockAllocationItems.allocationId} = ${stockAllocations.id}
      )`.mapWith(Number),
      activeItemCount: sql<number>`(
        select count(*) from ${stockAllocationItems}
        where ${stockAllocationItems.allocationId} = ${stockAllocations.id}
          and coalesce(${stockAllocationItems.approvedQty}, ${stockAllocationItems.allocatedQty}) > 0
      )`.mapWith(Number),
      totalAllocatedQty: sql<number>`(
        select coalesce(sum(${stockAllocationItems.allocatedQty}), 0)
        from ${stockAllocationItems}
        where ${stockAllocationItems.allocationId} = ${stockAllocations.id}
      )`.mapWith(Number),
      totalEffectiveQty: sql<number>`(
        select coalesce(sum(coalesce(${stockAllocationItems.approvedQty}, ${stockAllocationItems.allocatedQty})), 0)
        from ${stockAllocationItems}
        where ${stockAllocationItems.allocationId} = ${stockAllocations.id}
      )`.mapWith(Number),
      totalReportedQty: sql<number>`(
        select coalesce(sum(${stockAllocationItems.reportedQty}), 0)
        from ${stockAllocationItems}
        where ${stockAllocationItems.allocationId} = ${stockAllocations.id}
      )`.mapWith(Number),
      materialCount: sql<number>`(
        select count(*) from ${restockMaterialItems}
        where ${restockMaterialItems.allocationId} = ${stockAllocations.id}
      )`.mapWith(Number),
      /**
       * Kode batch dapur asal barang (jejak FIFO, P06). Satu alokasi bisa
       * mengambil dari beberapa batch; badge di UI menampilkan semuanya.
       */
      productionBatchCodes: sql<string[]>`(
        select coalesce(
          array_agg(distinct ${productionBatches.batchCode} order by ${productionBatches.batchCode}),
          '{}'
        )
        from ${stockAllocationItems}
        inner join ${productionBatches}
          on ${productionBatches.id} = ${stockAllocationItems.productionBatchId}
        where ${stockAllocationItems.allocationId} = ${stockAllocations.id}
      )`,
    })
    .from(stockAllocations)
    .leftJoin(branches, eq(branches.id, stockAllocations.branchId))
    .leftJoin(users, eq(users.id, stockAllocations.staffId))
    .leftJoin(shifts, eq(shifts.id, stockAllocations.shiftId))
    .where(clauses.length > 0 ? and(...clauses) : undefined)
    .orderBy(
      desc(stockAllocations.allocationDate),
      desc(stockAllocations.createdAt),
    );

  return rows.map((row) => ({
    ...row,
    receivedAt: row.receivedAt?.toISOString() ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export type AllocationAdminRow = Awaited<
  ReturnType<typeof listAllocationsForAdmin>
>[number];

/**
 * Alokasi PENDING yang boleh dipakai staff saat buka shift:
 * - paket yang sudah ditugaskan ke staff tersebut, atau
 * - paket terbuka di cabang (staff belum ditentukan).
 *
 * `unitHpp` sengaja tidak diambil agar HPP tidak bocor ke role staff.
 */
export async function getAvailableAllocationsForStaff(
  staffId: string,
  date: string,
) {
  const allocations = await db
    .select({
      id: stockAllocations.id,
      allocationDate: stockAllocations.allocationDate,
      type: stockAllocations.type,
      status: stockAllocations.status,
      branchId: stockAllocations.branchId,
      branchName: branches.name,
      staffId: stockAllocations.staffId,
      note: stockAllocations.note,
      createdAt: stockAllocations.createdAt,
    })
    .from(stockAllocations)
    .leftJoin(branches, eq(branches.id, stockAllocations.branchId))
    .where(
      and(
        eq(stockAllocations.allocationDate, date),
        eq(stockAllocations.status, "PENDING"),
        eq(stockAllocations.type, "INITIAL"),
        or(
          eq(stockAllocations.staffId, staffId),
          isNull(stockAllocations.staffId),
        ),
      ),
    )
    .orderBy(asc(stockAllocations.createdAt));

  if (allocations.length === 0) return [];

  const itemRows = await db
    .select({
      allocationId: stockAllocationItems.allocationId,
      productId: stockAllocationItems.productId,
      productName: stockAllocationItems.productName,
      unitPrice: stockAllocationItems.unitPrice,
      allocatedQty: stockAllocationItems.allocatedQty,
    })
    .from(stockAllocationItems)
    .where(
      inArray(
        stockAllocationItems.allocationId,
        allocations.map((row) => row.id),
      ),
    )
    .orderBy(asc(stockAllocationItems.productName));

  const itemsByAllocation = new Map<
    string,
    (typeof itemRows)[number][]
  >();
  for (const item of itemRows) {
    const list = itemsByAllocation.get(item.allocationId) ?? [];
    list.push(item);
    itemsByAllocation.set(item.allocationId, list);
  }

  return allocations.map((row) => ({
    id: row.id,
    allocationDate: row.allocationDate,
    type: row.type,
    status: row.status,
    branchId: row.branchId,
    branchName: row.branchName,
    staffId: row.staffId,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    items: (itemsByAllocation.get(row.id) ?? []).map((item) => ({
      productId: item.productId,
      productName: item.productName,
      unitPrice: item.unitPrice,
      allocatedQty: item.allocatedQty,
    })),
  }));
}

export type AvailableAllocation = Awaited<
  ReturnType<typeof getAvailableAllocationsForStaff>
>[number];

/** Rincian satu alokasi beserta seluruh item snapshot (khusus admin). */
export async function getAllocationDetail(id: string) {
  const [allocation] = await db
    .select({
      id: stockAllocations.id,
      allocationDate: stockAllocations.allocationDate,
      type: stockAllocations.type,
      status: stockAllocations.status,
      branchId: stockAllocations.branchId,
      branchName: branches.name,
      branchBusinessUnitId: branches.businessUnitId,
      staffId: stockAllocations.staffId,
      staffName: users.name,
      shiftId: stockAllocations.shiftId,
      shiftStatus: shifts.status,
      note: stockAllocations.note,
      discrepancyNote: stockAllocations.discrepancyNote,
      resolveNote: stockAllocations.resolveNote,
      createdById: stockAllocations.createdById,
      receivedById: stockAllocations.receivedById,
      resolvedById: stockAllocations.resolvedById,
      receivedAt: stockAllocations.receivedAt,
      resolvedAt: stockAllocations.resolvedAt,
      createdAt: stockAllocations.createdAt,
      updatedAt: stockAllocations.updatedAt,
    })
    .from(stockAllocations)
    .leftJoin(branches, eq(branches.id, stockAllocations.branchId))
    .leftJoin(users, eq(users.id, stockAllocations.staffId))
    .leftJoin(shifts, eq(shifts.id, stockAllocations.shiftId))
    .where(eq(stockAllocations.id, id))
    .limit(1);

  if (!allocation) return null;

  const items = await db
    .select({
      id: stockAllocationItems.id,
      productId: stockAllocationItems.productId,
      productName: stockAllocationItems.productName,
      category: products.category,
      businessUnitId: products.businessUnitId,
      businessUnitName: businessUnits.name,
      unitPrice: stockAllocationItems.unitPrice,
      unitHpp: stockAllocationItems.unitHpp,
      allocatedQty: stockAllocationItems.allocatedQty,
      reportedQty: stockAllocationItems.reportedQty,
      approvedQty: stockAllocationItems.approvedQty,
      productionBatchId: stockAllocationItems.productionBatchId,
      productionBatchCode: productionBatches.batchCode,
    })
    .from(stockAllocationItems)
    .leftJoin(products, eq(products.id, stockAllocationItems.productId))
    .leftJoin(businessUnits, eq(businessUnits.id, products.businessUnitId))
    .leftJoin(
      productionBatches,
      eq(productionBatches.id, stockAllocationItems.productionBatchId),
    )
    .where(eq(stockAllocationItems.allocationId, id))
    .orderBy(asc(stockAllocationItems.productName));

  const materials = await db
    .select({
      id: restockMaterialItems.id,
      rawMaterialId: restockMaterialItems.rawMaterialId,
      materialName: restockMaterialItems.materialName,
      sentQty: restockMaterialItems.sentQty,
      reportedQty: restockMaterialItems.reportedQty,
      finalQty: restockMaterialItems.finalQty,
      unitCostCents: restockMaterialItems.unitCostCents,
      category: rawMaterials.category,
      purchaseUnit: rawMaterials.purchaseUnit,
      usageUnit: rawMaterials.usageUnit,
      conversionFactor: rawMaterials.conversionFactor,
      businessUnitId: rawMaterials.businessUnitId,
    })
    .from(restockMaterialItems)
    .innerJoin(
      rawMaterials,
      eq(rawMaterials.id, restockMaterialItems.rawMaterialId),
    )
    .where(eq(restockMaterialItems.allocationId, id))
    .orderBy(asc(restockMaterialItems.materialName));

  const shiftStockRows = allocation.shiftId
    ? await db
        .select({
          productId: shiftStock.productId,
          openingStock: shiftStock.openingStock,
          restockedQty: shiftStock.restockedQty,
          soldQty: shiftStock.soldQty,
          wasteQty: shiftStock.wasteQty,
          physicalStock: shiftStock.physicalStock,
        })
        .from(shiftStock)
        .where(eq(shiftStock.shiftId, allocation.shiftId))
    : [];

  const soldByProductId = new Map<string, number>();
  for (const row of shiftStockRows) {
    if (row.productId) {
      soldByProductId.set(row.productId, row.soldQty);
    }
  }

  return {
    ...allocation,
    receivedAt: allocation.receivedAt?.toISOString() ?? null,
    resolvedAt: allocation.resolvedAt?.toISOString() ?? null,
    createdAt: allocation.createdAt.toISOString(),
    updatedAt: allocation.updatedAt.toISOString(),
    items: items.map((item) => ({
      ...item,
      soldQty: soldByProductId.get(item.productId) ?? 0,
    })),
    materials,
    shiftStock: shiftStockRows,
  };
}

export type AllocationDetail = NonNullable<
  Awaited<ReturnType<typeof getAllocationDetail>>
>;

/**
 * Alokasi terakhir sebelum tanggal tertentu untuk tombol "Salin dari kemarin".
 * Bila cabang/staff dipilih, hanya alokasi dengan tujuan yang sama yang dipakai
 * agar qty yang disalin relevan. Alokasi CANCELLED tidak ikut dipertimbangkan.
 */
export async function getPreviousAllocationForCopy(
  date: string,
  filters: { branchId?: string; staffId?: string } = {},
) {
  const clauses: SQL[] = [
    lt(stockAllocations.allocationDate, date),
    ne(stockAllocations.status, "CANCELLED"),
  ];
  if (filters.branchId) {
    clauses.push(eq(stockAllocations.branchId, filters.branchId));
  }
  if (filters.staffId) {
    clauses.push(eq(stockAllocations.staffId, filters.staffId));
  }

  const [allocation] = await db
    .select({
      id: stockAllocations.id,
      allocationDate: stockAllocations.allocationDate,
      status: stockAllocations.status,
      branchId: stockAllocations.branchId,
      branchName: branches.name,
      staffId: stockAllocations.staffId,
      staffName: users.name,
    })
    .from(stockAllocations)
    .leftJoin(branches, eq(branches.id, stockAllocations.branchId))
    .leftJoin(users, eq(users.id, stockAllocations.staffId))
    .where(and(...clauses))
    .orderBy(
      desc(stockAllocations.allocationDate),
      desc(stockAllocations.createdAt),
    )
    .limit(1);

  if (!allocation) return null;

  const items = await db
    .select({
      productId: stockAllocationItems.productId,
      productName: stockAllocationItems.productName,
      allocatedQty: stockAllocationItems.allocatedQty,
    })
    .from(stockAllocationItems)
    .where(eq(stockAllocationItems.allocationId, allocation.id))
    .orderBy(asc(stockAllocationItems.productName));

  return { ...allocation, items };
}

export type PreviousAllocation = NonNullable<
  Awaited<ReturnType<typeof getPreviousAllocationForCopy>>
>;
