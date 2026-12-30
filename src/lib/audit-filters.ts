import type { RawSearchParams } from "./data-table";

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  SALE_VOID: "Batalkan transaksi",
  SHIFT_REOPEN: "Buka kembali shift",
  SETTLEMENT_VERIFY: "Verifikasi setoran",
  SETTLEMENT_REOPEN: "Buka kembali setoran",
  EXPENSE_REVIEW_REOPEN: "Buka kembali pengeluaran",
  QRIS_REVIEW_REOPEN: "Buka kembali rekonsiliasi QRIS",
  EXPENSE_CANCEL: "Batalkan pengeluaran",
  DATA_CORRECTION: "Koreksi data",
  SHIFT_CANCEL: "Batalkan shift",
  SHIFT_FORCE_CLOSE: "Tutup paksa shift",
  SHIFT_AUTO_CLOSE: "Tutup shift otomatis",
  SHIFT_COMPLETE: "Lengkapi shift",
  SHIFT_JOIN: "Gabung shift",
  SHIFT_LEAVE: "Keluar dari shift",
  STAFF_CREATE: "Tambah akun staff",
  STAFF_UPDATE: "Ubah akun staff",
  STAFF_SESSIONS_REVOKE: "Cabut sesi staff",
  STAFF_PASSWORD_RESET: "Reset password staff",
  STAFF_PASSWORD_CHANGE: "Ganti password akun",
  STAFF_REGISTRATION_APPROVE: "Verifikasi pendaftaran staff",
  STAFF_REGISTRATION_REJECT: "Tolak pendaftaran staff",
  EMPLOYEE_LINK: "Tautkan data karyawan",
  EMPLOYEE_UNLINK: "Lepas tautan karyawan",
  EMPLOYEE_DELETE: "Hapus data karyawan",
  WAGE_PERSON_SAVE: "Atur uang harian & gaji",
  KITCHEN_COST_SAVE: "Atur biaya dapur",
  KITCHEN_PRICE_SAVE: "Atur harga dapur",
  PRODUCT_CREATE: "Tambah produk",
  PRODUCT_UPDATE: "Ubah produk",
  BRANCH_CREATE: "Tambah cabang",
  BRANCH_UPDATE: "Ubah cabang",
  BRANCH_POINT_SET: "Setujui titik cabang",
  SCHEDULE_SET: "Atur jadwal cabang",
  SCHEDULE_DELETE: "Hapus jadwal cabang",
  SCHEDULE_LINK: "Tautkan nama jadwal ke akun",
  SCHEDULE_MOVE: "Pindah cabang mendadak",
  BUSINESS_UNIT_CREATE: "Tambah unit usaha",
  BUSINESS_UNIT_UPDATE: "Ubah unit usaha",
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
  ALLOCATION_CORRECT: "Koreksi alokasi stok",
  ALLOCATION_CANCEL: "Batalkan alokasi stok",
  ALLOCATION_FALLBACK: "Buka shift tanpa alokasi",
  HANDOVER_CREATE: "Catat serah terima",
  HANDOVER_REVISE: "Ubah jumlah serah terima",
  HANDOVER_CONFIRM: "Setujui serah terima",
  HANDOVER_DISPUTE: "Lapor jumlah serah terima beda",
  HANDOVER_CANCEL: "Batalkan serah terima",
  HANDOVER_OPEN_UNCONFIRMED: "Buka shift sebelum dicek dapur",
  RESTOCK_REQUEST_CREATE: "Minta restock",
  RESTOCK_REQUEST_REJECT: "Tolak request restock",
  RESTOCK_SEND: "Kirim restock",
  RESTOCK_CONFIRM: "Konfirmasi terima restock",
  TRANSACTION_PAYMENT_METHOD_CHANGE: "Ubah metode pembayaran (staff)",
  MASTER_REQUEST_CREATE: "Ajukan master baru",
  MASTER_REQUEST_APPROVE: "Setujui pengajuan master",
  MASTER_REQUEST_REJECT: "Tolak pengajuan master",
  RAW_MATERIAL_CREATE: "Tambah bahan baku",
  RAW_MATERIAL_UPDATE: "Ubah bahan baku",
  RAW_MATERIAL_ADJUST: "Stock opname bahan baku",
  MATERIAL_UNIT_CREATE: "Tambah satuan barang",
  MATERIAL_UNIT_UPDATE: "Ubah satuan barang",
  RAW_MATERIAL_PURCHASE_CREATE: "Catat belanja bahan",
  RAW_MATERIAL_PURCHASE_VOID: "Batalkan belanja bahan",
  PRODUCT_RECIPE_UPSERT: "Simpan resep produk",
  DOUGH_SAVE: "Simpan adonan",
  PRODUCTION_BATCH_CREATE: "Catat batch produksi",
  PRODUCTION_BATCH_VOID: "Batalkan batch produksi",
  KITCHEN_REQUEST_CREATE: "Dapur minta barang",
  KITCHEN_REQUEST_CANCEL: "Batalkan permintaan dapur",
  KITCHEN_REQUEST_REJECT: "Tolak permintaan dapur",
  KITCHEN_REQUEST_SEND: "Barang dipakai dapur",
  KITCHEN_REQUEST_VOID: "Batalkan barang dipakai dapur",
  OUTLET_REQUEST_CREATE: "Gerobak minta barang",
  OUTLET_REQUEST_CANCEL: "Ganti permintaan gerobak",
  OUTLET_REQUEST_REJECT: "Tolak permintaan gerobak",
  OUTLET_REQUEST_SEND: "Kirim barang ke gerobak",
  OUTLET_REQUEST_RECEIVE: "Gerobak terima barang",
  OUTLET_REQUEST_RESOLVE: "Selesaikan selisih kiriman",
  OUTLET_REQUEST_VOID: "Batalkan kiriman ke gerobak",
};

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  SHIFT: "Shift",
  TRANSACTION: "Transaksi",
  EXPENSE: "Pengeluaran",
  STAFF: "Staff",
  STAFF_REGISTRATION: "Pendaftaran staff",
  EMPLOYEE: "Data karyawan",
  WAGE_PERSON: "Uang harian & gaji",
  KITCHEN_COST: "Biaya & harga dapur",
  PRODUCT: "Produk",
  BRANCH: "Cabang",
  BRANCH_SCHEDULE: "Jadwal cabang",
  BUSINESS_UNIT: "Unit usaha",
  EXPENSE_CATEGORY: "Kategori pengeluaran",
  PAYMENT_METHOD: "Metode pembayaran",
  FINANCE_ENTRY: "Catatan keuangan",
  ROLE_PERMISSION: "Hak akses role",
  STOCK_ALLOCATION: "Alokasi stok",
  STOCK_HANDOVER: "Serah terima dagangan",
  RESTOCK_REQUEST: "Request restock",
  MASTER_REQUEST: "Pengajuan master",
  RAW_MATERIAL: "Bahan baku",
  MATERIAL_UNIT: "Satuan barang",
  RAW_MATERIAL_PURCHASE: "Belanja bahan",
  PRODUCT_RECIPE: "Resep produk",
  DOUGH: "Adonan",
  PRODUCTION_BATCH: "Batch produksi",
  KITCHEN_REQUEST: "Barang dipakai dapur",
  OUTLET_REQUEST: "Permintaan gerobak",
};

export const AUDIT_PAGE_SIZES = [20, 50, 100] as const;
export const DEFAULT_AUDIT_PAGE_SIZE = 20;
export const SYSTEM_ACTOR_FILTER = "SYSTEM";

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_QUERY_LENGTH = 100;

export type AuditFilterState = {
  fromKey?: string;
  toKey?: string;
  action?: string;
  entityType?: string;
  actorId?: string;
  q: string;
  page: number;
  pageSize: number;
  offset: number;
  hasActiveFilters: boolean;
  activeFilterCount: number;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function positiveInt(value: string | undefined): number | null {
  if (!value || !/^\d{1,6}$/.test(value)) return null;
  const parsed = Number(value);
  return parsed > 0 ? parsed : null;
}

function validDateKey(value: string | undefined): string | undefined {
  if (!value || !DATE_KEY_RE.test(value)) return undefined;
  const [year, month, day] = value.split("-").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return undefined;
  }
  return value;
}

export function parseAuditFilters(params: RawSearchParams): AuditFilterState {
  let fromKey = validDateKey(first(params.from));
  let toKey = validDateKey(first(params.to));
  if (fromKey && toKey && fromKey > toKey) {
    [fromKey, toKey] = [toKey, fromKey];
  }

  const rawAction = first(params.action)?.trim();
  const action =
    rawAction && rawAction in AUDIT_ACTION_LABELS ? rawAction : undefined;

  const rawEntity = first(params.entityType)?.trim();
  const entityType =
    rawEntity && rawEntity in AUDIT_ENTITY_LABELS ? rawEntity : undefined;

  const rawActor = first(params.actorId)?.trim();
  const actorId =
    rawActor === SYSTEM_ACTOR_FILTER || (rawActor && UUID_RE.test(rawActor))
      ? rawActor
      : undefined;

  const q = (first(params.q) ?? "").trim().slice(0, MAX_QUERY_LENGTH);

  const requestedSize = positiveInt(first(params.size));
  const pageSize =
    requestedSize &&
    (AUDIT_PAGE_SIZES as readonly number[]).includes(requestedSize)
      ? requestedSize
      : DEFAULT_AUDIT_PAGE_SIZE;

  const page = positiveInt(first(params.page)) ?? 1;

  const activeFilterCount =
    (q ? 1 : 0) +
    (action ? 1 : 0) +
    (entityType ? 1 : 0) +
    (actorId ? 1 : 0) +
    (fromKey || toKey ? 1 : 0);

  return {
    fromKey,
    toKey,
    action,
    entityType,
    actorId,
    q,
    page,
    pageSize,
    offset: (page - 1) * pageSize,
    hasActiveFilters: activeFilterCount > 0,
    activeFilterCount,
  };
}
