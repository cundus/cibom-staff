import { db, type DbExecutor } from "@/db";
import { auditLogs } from "@/db/schema";
import { ServiceError } from "./errors";

/** Aksi yang dicatat di audit log. Tambahkan entri baru saat reversal dibuat. */
export const AUDIT_ACTIONS = {
  SALE_VOID: "SALE_VOID",
  SHIFT_REOPEN: "SHIFT_REOPEN",
  SETTLEMENT_VERIFY: "SETTLEMENT_VERIFY",
  SETTLEMENT_REOPEN: "SETTLEMENT_REOPEN",
  EXPENSE_REVIEW_REOPEN: "EXPENSE_REVIEW_REOPEN",
  QRIS_REVIEW_REOPEN: "QRIS_REVIEW_REOPEN",
  EXPENSE_CANCEL: "EXPENSE_CANCEL",
  SHIFT_CANCEL: "SHIFT_CANCEL",
  SHIFT_FORCE_CLOSE: "SHIFT_FORCE_CLOSE",
  STAFF_CREATE: "STAFF_CREATE",
  STAFF_UPDATE: "STAFF_UPDATE",
  STAFF_SESSIONS_REVOKE: "STAFF_SESSIONS_REVOKE",
  PRODUCT_CREATE: "PRODUCT_CREATE",
  PRODUCT_UPDATE: "PRODUCT_UPDATE",
  BRANCH_CREATE: "BRANCH_CREATE",
  BRANCH_UPDATE: "BRANCH_UPDATE",
  BUSINESS_UNIT_CREATE: "BUSINESS_UNIT_CREATE",
  BUSINESS_UNIT_UPDATE: "BUSINESS_UNIT_UPDATE",
  EXPENSE_CATEGORY_CREATE: "EXPENSE_CATEGORY_CREATE",
  EXPENSE_CATEGORY_UPDATE: "EXPENSE_CATEGORY_UPDATE",
  PAYMENT_METHOD_CREATE: "PAYMENT_METHOD_CREATE",
  PAYMENT_METHOD_UPDATE: "PAYMENT_METHOD_UPDATE",
  FINANCE_ENTRY_CREATE: "FINANCE_ENTRY_CREATE",
  FINANCE_ENTRY_VOID: "FINANCE_ENTRY_VOID",
  ROLE_PERMISSION_UPDATE: "ROLE_PERMISSION_UPDATE",
  ROLE_PERMISSION_RESET: "ROLE_PERMISSION_RESET",
  ALLOCATION_CREATE: "ALLOCATION_CREATE",
  ALLOCATION_OVERRIDE: "ALLOCATION_OVERRIDE",
  ALLOCATION_RESOLVE: "ALLOCATION_RESOLVE",
  ALLOCATION_CANCEL: "ALLOCATION_CANCEL",
  ALLOCATION_FALLBACK: "ALLOCATION_FALLBACK",
  RESTOCK_REQUEST_CREATE: "RESTOCK_REQUEST_CREATE",
  RESTOCK_REQUEST_REJECT: "RESTOCK_REQUEST_REJECT",
  RESTOCK_SEND: "RESTOCK_SEND",
  RESTOCK_CONFIRM: "RESTOCK_CONFIRM",
  TRANSACTION_PAYMENT_METHOD_CHANGE: "TRANSACTION_PAYMENT_METHOD_CHANGE",
  MASTER_REQUEST_CREATE: "MASTER_REQUEST_CREATE",
  MASTER_REQUEST_APPROVE: "MASTER_REQUEST_APPROVE",
  MASTER_REQUEST_REJECT: "MASTER_REQUEST_REJECT",
  RAW_MATERIAL_CREATE: "RAW_MATERIAL_CREATE",
  RAW_MATERIAL_UPDATE: "RAW_MATERIAL_UPDATE",
  RAW_MATERIAL_ADJUST: "RAW_MATERIAL_ADJUST",
  RAW_MATERIAL_PURCHASE_CREATE: "RAW_MATERIAL_PURCHASE_CREATE",
  RAW_MATERIAL_PURCHASE_VOID: "RAW_MATERIAL_PURCHASE_VOID",
  PRODUCT_RECIPE_UPSERT: "PRODUCT_RECIPE_UPSERT",
  PRODUCTION_BATCH_CREATE: "PRODUCTION_BATCH_CREATE",
  PRODUCTION_BATCH_VOID: "PRODUCTION_BATCH_VOID",
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export const AUDIT_ENTITY_TYPES = {
  SHIFT: "SHIFT",
  TRANSACTION: "TRANSACTION",
  EXPENSE: "EXPENSE",
  STAFF: "STAFF",
  PRODUCT: "PRODUCT",
  BRANCH: "BRANCH",
  BUSINESS_UNIT: "BUSINESS_UNIT",
  EXPENSE_CATEGORY: "EXPENSE_CATEGORY",
  PAYMENT_METHOD: "PAYMENT_METHOD",
  FINANCE_ENTRY: "FINANCE_ENTRY",
  ROLE_PERMISSION: "ROLE_PERMISSION",
  STOCK_ALLOCATION: "STOCK_ALLOCATION",
  RESTOCK_REQUEST: "RESTOCK_REQUEST",
  MASTER_REQUEST: "MASTER_REQUEST",
  RAW_MATERIAL: "RAW_MATERIAL",
  RAW_MATERIAL_PURCHASE: "RAW_MATERIAL_PURCHASE",
  PRODUCT_RECIPE: "PRODUCT_RECIPE",
  PRODUCTION_BATCH: "PRODUCTION_BATCH",
} as const;

export type AuditEntityType =
  (typeof AUDIT_ENTITY_TYPES)[keyof typeof AUDIT_ENTITY_TYPES];

/** Alasan reversal minimal 10 karakter, agar koreksi tidak tanpa penjelasan. */
export const MIN_REVERSAL_REASON = 10;

/** Validasi ulang alasan di service (form/route juga memvalidasi lewat Zod). */
export function requireReversalReason(reason: string) {
  const trimmed = reason.trim();
  if (trimmed.length < MIN_REVERSAL_REASON) {
    throw new ServiceError(
      `Alasan minimal ${MIN_REVERSAL_REASON} karakter.`,
      400,
      { reason: `Tulis alasan minimal ${MIN_REVERSAL_REASON} karakter` },
    );
  }
  return trimmed;
}

export type AuditInput = {
  actorId: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  reason: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
};

/**
 * Tulis satu baris audit. Panggil dengan `tx` yang sama dengan mutasinya agar
 * log ikut rollback bila mutasi gagal.
 */
export async function recordAudit(
  input: AuditInput,
  executor: DbExecutor = db,
) {
  const [row] = await executor
    .insert(auditLogs)
    .values({
      actorId: input.actorId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      reason: input.reason,
      before: input.before,
      after: input.after,
    })
    .returning({ id: auditLogs.id, createdAt: auditLogs.createdAt });
  return row;
}
