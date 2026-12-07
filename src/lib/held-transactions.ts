export const MAX_HELD_TRANSACTIONS = 20;

export type HeldTransactionItem = {
  shiftStockId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
};

export type HeldTransaction = {
  id: string;
  label: string;
  note: string | null;
  items: HeldTransactionItem[];
  createdAt: string;
};

export type StockAvailability = {
  id: string;
  productName: string;
  remaining: number;
};

export type AdjustedHeldItem = {
  productName: string;
  requested: number;
  available: number;
};

export type ResolvedHeldCart = {
  cart: Record<string, number>;
  adjustedItems: AdjustedHeldItem[];
  unavailableItems: string[];
  restoredItemCount: number;
};

export function heldTransactionsStorageKey(shiftId: string): string {
  return `cibom:held-transactions:${shiftId}`;
}

function isValidHeldItem(value: unknown): value is HeldTransactionItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.shiftStockId === "string" &&
    item.shiftStockId.length > 0 &&
    typeof item.productName === "string" &&
    typeof item.unitPrice === "number" &&
    Number.isFinite(item.unitPrice) &&
    item.unitPrice >= 0 &&
    typeof item.quantity === "number" &&
    Number.isInteger(item.quantity) &&
    item.quantity > 0
  );
}

function isValidHeldTransaction(value: unknown): value is HeldTransaction {
  if (!value || typeof value !== "object") return false;
  const tx = value as Record<string, unknown>;
  return (
    typeof tx.id === "string" &&
    tx.id.length > 0 &&
    typeof tx.label === "string" &&
    tx.label.length > 0 &&
    (tx.note === null || typeof tx.note === "string") &&
    typeof tx.createdAt === "string" &&
    Array.isArray(tx.items) &&
    tx.items.length > 0 &&
    tx.items.every(isValidHeldItem)
  );
}

export function parseHeldTransactions(raw: string | null): HeldTransaction[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidHeldTransaction)
      .slice(0, MAX_HELD_TRANSACTIONS);
  } catch {
    return [];
  }
}

const EMPTY_HELD_TRANSACTIONS: HeldTransaction[] = [];
const heldSnapshotCache = new Map<
  string,
  { raw: string | null; parsed: HeldTransaction[] }
>();
const heldListeners = new Set<() => void>();

function notifyHeldListeners() {
  for (const listener of heldListeners) {
    listener();
  }
}

export function getServerHeldTransactionsSnapshot(): HeldTransaction[] {
  return EMPTY_HELD_TRANSACTIONS;
}

export function getHeldTransactionsSnapshot(
  shiftId: string,
): HeldTransaction[] {
  if (typeof window === "undefined") return EMPTY_HELD_TRANSACTIONS;
  const key = heldTransactionsStorageKey(shiftId);
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    return EMPTY_HELD_TRANSACTIONS;
  }
  const cached = heldSnapshotCache.get(key);
  if (cached && cached.raw === raw) {
    return cached.parsed;
  }
  const parsed = parseHeldTransactions(raw);
  heldSnapshotCache.set(key, { raw, parsed });
  return parsed;
}

export function subscribeHeldTransactions(
  shiftId: string,
  callback: () => void,
): () => void {
  heldListeners.add(callback);
  if (typeof window === "undefined") {
    return () => {
      heldListeners.delete(callback);
    };
  }
  const key = heldTransactionsStorageKey(shiftId);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === key) {
      callback();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    heldListeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

export function loadHeldTransactions(shiftId: string): HeldTransaction[] {
  return getHeldTransactionsSnapshot(shiftId);
}

export function saveHeldTransactions(
  shiftId: string,
  list: HeldTransaction[],
): void {
  if (typeof window === "undefined") return;
  const key = heldTransactionsStorageKey(shiftId);
  const trimmed = list.slice(0, MAX_HELD_TRANSACTIONS);
  try {
    if (trimmed.length === 0) {
      window.localStorage.removeItem(key);
      heldSnapshotCache.set(key, { raw: null, parsed: EMPTY_HELD_TRANSACTIONS });
    } else {
      const raw = JSON.stringify(trimmed);
      window.localStorage.setItem(key, raw);
      heldSnapshotCache.set(key, { raw, parsed: trimmed });
    }
  } catch {
    // Abaikan kegagalan quota/private mode agar kasir tetap bisa bertransaksi.
  }
  notifyHeldListeners();
}

export function createHeldTransaction(input: {
  items: HeldTransactionItem[];
  label?: string;
  note?: string;
  nextSequence: number;
  now?: Date;
  id?: string;
}): HeldTransaction {
  const cleanLabel = input.label?.trim() || `Pesanan #${input.nextSequence}`;
  const cleanNote = input.note?.trim() || null;
  const id =
    input.id ??
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `held-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  return {
    id,
    label: cleanLabel,
    note: cleanNote,
    items: input.items.map((item) => ({
      shiftStockId: item.shiftStockId,
      productName: item.productName,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
    })),
    createdAt: (input.now ?? new Date()).toISOString(),
  };
}

export function heldTransactionSummary(tx: HeldTransaction): {
  itemCount: number;
  total: number;
} {
  let itemCount = 0;
  let total = 0;
  for (const item of tx.items) {
    itemCount += item.quantity;
    total += item.quantity * item.unitPrice;
  }
  return { itemCount, total };
}

/**
 * Pulihkan transaksi ditunda ke keranjang aktif sembari menyesuaikan jumlah
 * dengan sisa stok terbaru agar tidak melebihi stok yang tersedia.
 */
export function resolveHeldTransactionToCart(
  held: HeldTransaction,
  stock: StockAvailability[],
): ResolvedHeldCart {
  const stockById = new Map(stock.map((item) => [item.id, item]));
  const cart: Record<string, number> = {};
  const adjustedItems: AdjustedHeldItem[] = [];
  const unavailableItems: string[] = [];
  let restoredItemCount = 0;

  for (const item of held.items) {
    const current = stockById.get(item.shiftStockId);
    const available = current ? Math.max(0, current.remaining) : 0;

    if (available <= 0) {
      unavailableItems.push(item.productName);
      continue;
    }

    const nextQty = Math.min(item.quantity, available);
    cart[item.shiftStockId] = nextQty;
    restoredItemCount += nextQty;

    if (nextQty < item.quantity) {
      adjustedItems.push({
        productName: item.productName,
        requested: item.quantity,
        available: nextQty,
      });
    }
  }

  return {
    cart,
    adjustedItems,
    unavailableItems,
    restoredItemCount,
  };
}
