"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  BellRing,
  CheckCircle2,
  ChevronLeft,
  CircleAlert,
  Clock,
  HandCoins,
  Minus,
  PackageOpen,
  PackagePlus,
  PauseCircle,
  Play,
  Plus,
  QrCode,
  ReceiptText,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  ChangePaymentMethodDialog,
  type PaymentMethodCorrectionResult,
} from "@/components/change-payment-method-dialog";
import {
  PaymentKindIcon,
  paymentLabel,
  SplitPaymentBreakdown,
} from "@/components/payment-kind-badge";
import { MaterialQtyEditor } from "@/components/material-qty-editor";
import { PaymentMethodChangeBadge } from "@/components/payment-method-change-badge";
import { ProofUploadInput } from "@/components/proof-upload-input";
import { countedExpenseTotal, ShiftExpenses } from "@/components/shift-expenses";
import { calculateExpectedCash } from "@/lib/shift-cash";
import {
  calculatePaymentFee,
  cashPartOf,
  formatFeePercent,
  nonCashPartOf,
  paymentKind,
} from "@/lib/payment-method";
import {
  createHeldTransaction,
  getHeldTransactionsSnapshot,
  getServerHeldTransactionsSnapshot,
  heldTransactionSummary,
  MAX_HELD_TRANSACTIONS,
  resolveHeldTransactionToCart,
  saveHeldTransactions,
  subscribeHeldTransactions,
  type HeldTransaction,
} from "@/lib/held-transactions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Modal } from "@/components/ui/modal";
import { filterProductsForBusinessUnit } from "@/lib/business-units";
import { apiRequest } from "@/lib/client-api";
import type {
  ActivePaymentMethodOption,
  ExpenseCategoryOption,
  OpenShiftData,
  PendingRestock,
} from "@/queries";
import {
  categoryMeta,
  cn,
  formatRupiah,
  formatTime,
} from "@/lib/format";
import { formatOutletQty, outletUnit } from "@/lib/inventory";
import type { OutletMaterial } from "@/queries/outlet-requests";
import { LeaveShiftButton } from "./leave-shift-button";

type StockItem = OpenShiftData["stock"][number];
type ShiftTransaction = OpenShiftData["recentTransactions"][number];

type RestockProduct = {
  id: string;
  name: string;
  category: string;
  sellPrice: number;
  businessUnitId: string | null;
  businessUnitName?: string | null;
};

type ConfirmRestockResponse = {
  allocation: {
    id: string;
    status: "RECEIVED" | "DISCREPANCY";
    shiftId: string;
    receivedAt: string;
  };
  stock: {
    id: string;
    productId: string | null;
    productName: string;
    category: string;
    unitPrice: number;
    openingStock: number;
    restockedQty: number;
    soldQty: number;
    wasteQty: number;
    remaining: number;
  }[];
};

type SuccessPayment = {
  invoiceNumber: string;
  total: number;
  splitCashAmount: number;
  paymentMethod: "CASH" | "QRIS";
  paymentMethodName?: string | null;
  cashReceived: number;
  changeAmount: number;
  qrisReference: string | null;
  qrisPhotoKey?: string | null;
};

type SaleResponse = {
  transaction: {
    id: string;
    invoiceNumber: string;
    total: number;
    splitCashAmount: number;
    paymentMethod: "CASH" | "QRIS";
    paymentMethodId?: string | null;
    paymentMethodName?: string | null;
    cashReceived: number;
    changeAmount: number;
    qrisReference: string | null;
    qrisPhotoKey: string | null;
    qrisStatus: "PENDING" | "VERIFIED" | "DISPUTED" | null;
    createdAt: string;
  };
  items: {
    shiftStockId: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
  }[];
};

/** Jeda pengecekan penanda isi shift: jaga berdua dan jaga sendiri. */
const SHARED_CHECK_MS = 60_000;
const SOLO_CHECK_MS = 180_000;
/** Muat ulang penuh walau penanda sama, agar perubahan data master terbawa. */
const FULL_REFRESH_MS = 15 * 60_000;

export function PosScreen({
  initialShift,
  version,
  staffId,
  expenseCategories,
  paymentMethods,
  pendingRestocks: initialPendingRestocks,
  products: restockProducts,
  materials: restockMaterials,
}: {
  initialShift: OpenShiftData;
  /** Penanda isi shift saat halaman dimuat (`getActiveShiftVersion`). */
  version: string | null;
  staffId: string;
  expenseCategories: ExpenseCategoryOption[];
  paymentMethods: ActivePaymentMethodOption[];
  pendingRestocks: PendingRestock[];
  products: RestockProduct[];
  materials: OutletMaterial[];
}) {
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  /**
   * Satu kunci per percobaan checkout. Dipakai ulang saat retry setelah error
   * jaringan/server agar server tidak mencatat penjualan ganda, lalu dibuang
   * setelah sukses atau saat isi keranjang berubah.
   */
  const idempotencyKeyRef = useRef<string | null>(null);
  const [stock, setStock] = useState(initialShift.stock);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [totals, setTotals] = useState(initialShift.totals);
  const [recentTransactions, setRecentTransactions] = useState(
    initialShift.recentTransactions,
  );
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Semua");

  const me = initialShift.members.find((member) => member.id === staffId);
  const activeMembers = initialShift.members.filter((member) => member.isActive);
  const memberNames = activeMembers.map((member) => member.name).join(" & ");
  const isShared = activeMembers.length > 1;

  const [cartOpen, setCartOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [expensesOpen, setExpensesOpen] = useState(false);
  const [expenses, setExpenses] = useState(initialShift.expenses);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);

  // Data terbaru dari server (penjualan teman, restock) menggantikan angka di
  // layar. Keranjang tidak disentuh.
  const [syncedShift, setSyncedShift] = useState(initialShift);
  if (syncedShift !== initialShift) {
    setSyncedShift(initialShift);
    setStock(initialShift.stock);
    setTotals(initialShift.totals);
    setRecentTransactions(initialShift.recentTransactions);
    setExpenses(initialShift.expenses);
  }
  const subscribeHeld = useCallback(
    (onStoreChange: () => void) =>
      subscribeHeldTransactions(initialShift.id, onStoreChange),
    [initialShift.id],
  );
  const getHeldSnapshot = useCallback(
    () => getHeldTransactionsSnapshot(initialShift.id),
    [initialShift.id],
  );
  const heldTransactions = useSyncExternalStore(
    subscribeHeld,
    getHeldSnapshot,
    getServerHeldTransactionsSnapshot,
  );
  const [heldSequenceOffset, setHeldSequenceOffset] = useState(0);
  const nextHeldSequence = heldTransactions.length + heldSequenceOffset + 1;
  const [holdModalOpen, setHoldModalOpen] = useState(false);
  const [holdLabel, setHoldLabel] = useState("");
  const [holdNote, setHoldNote] = useState("");
  const [heldListOpen, setHeldListOpen] = useState(false);
  const [pendingResumeId, setPendingResumeId] = useState<string | null>(null);
  const [successPayment, setSuccessPayment] = useState<SuccessPayment | null>(
    null,
  );

  const [handledRestockIds, setHandledRestockIds] = useState<string[]>([]);
  const pendingRestocks = useMemo(
    () =>
      initialPendingRestocks.filter(
        (restock) => !handledRestockIds.includes(restock.id),
      ),
    [initialPendingRestocks, handledRestockIds],
  );
  const allowedRestockProducts = useMemo(
    () =>
      filterProductsForBusinessUnit(
        restockProducts,
        initialShift.branch.businessUnitId,
      ),
    [restockProducts, initialShift.branch.businessUnitId],
  );
  const allowedRestockMaterials = useMemo(
    () =>
      filterProductsForBusinessUnit(
        restockMaterials,
        initialShift.branch.businessUnitId,
      ),
    [restockMaterials, initialShift.branch.businessUnitId],
  );
  const [restockRequestOpen, setRestockRequestOpen] = useState(false);
  const [requestQty, setRequestQty] = useState<Record<string, number>>({});
  const [requestMaterialQty, setRequestMaterialQty] = useState<
    Record<string, number>
  >({});
  const [requestNote, setRequestNote] = useState("");
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requestSending, setRequestSending] = useState(false);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiveQty, setReceiveQty] = useState<Record<string, string>>({});
  const [receiveNotes, setReceiveNotes] = useState<Record<string, string>>({});
  const [receiveError, setReceiveError] = useState<string | null>(null);
  const [receivingId, setReceivingId] = useState<string | null>(null);

  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "QRIS">("CASH");
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState<
    string | null
  >(() => paymentMethods[0]?.id ?? null);
  const selectedPaymentMethod = useMemo(
    () =>
      paymentMethods.find((method) => method.id === selectedPaymentMethodId) ??
      paymentMethods[0] ??
      null,
    [paymentMethods, selectedPaymentMethodId],
  );
  /** Bayar campur: sebagian tunai, sisanya lewat `selectedPaymentMethod`. */
  const [splitMode, setSplitMode] = useState(false);
  const [splitCash, setSplitCash] = useState(0);
  const nonCashMethods = useMemo(
    () => paymentMethods.filter((method) => method.kind !== "CASH"),
    [paymentMethods],
  );
  const canSplit =
    nonCashMethods.length > 0 &&
    paymentMethods.some((method) => method.kind === "CASH");
  const requiresProofPhoto =
    paymentMethod === "QRIS" &&
    (selectedPaymentMethod ? selectedPaymentMethod.requireProofPhoto : true);
  const requiresReference =
    paymentMethod === "QRIS" &&
    Boolean(selectedPaymentMethod?.requireReference);
  const [cashReceived, setCashReceived] = useState(0);
  const [qrisReference, setQrisReference] = useState("");
  const [qrisPhotoKey, setQrisPhotoKey] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Penjualan teman dan kiriman restock ikut muncul tanpa staff harus reload.
  // Yang dicek berkala hanya penanda isi shift; halaman dimuat ulang bila
  // penandanya berubah, atau sesekali agar perubahan data master ikut terbawa.
  useEffect(() => {
    let active = true;
    let checking = false;
    const loadedAt = Date.now();

    async function check() {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      const result = await apiRequest<{ version: string | null }>(
        "/api/shifts/active/version",
      );
      checking = false;
      if (!active) return;
      const changed = result.ok
        ? result.data.version !== version
        : result.status === 401 || result.status === 403;
      if (changed || Date.now() - loadedAt >= FULL_REFRESH_MS) router.refresh();
    }
    function handleMessage(event: MessageEvent) {
      const data = event.data as unknown;
      if (
        typeof data === "object" &&
        data !== null &&
        (data as { type?: unknown }).type === "push-received"
      ) {
        void check();
      }
    }

    const timer = window.setInterval(
      check,
      isShared ? SHARED_CHECK_MS : SOLO_CHECK_MS,
    );
    document.addEventListener("visibilitychange", check);
    navigator.serviceWorker?.addEventListener("message", handleMessage);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      navigator.serviceWorker?.removeEventListener("message", handleMessage);
    };
    // `initialShift` baru berarti halaman baru dimuat: hitung ulang waktunya.
  }, [router, isShared, version, initialShift]);

  const categories = useMemo(
    () => ["Semua", ...Array.from(new Set(stock.map((item) => item.category)))],
    [stock],
  );

  const filteredStock = useMemo(() => {
    const query = search.trim().toLowerCase();
    return stock.filter((item) => {
      const matchCategory = category === "Semua" || item.category === category;
      const matchQuery =
        !query || item.productName.toLowerCase().includes(query);
      return matchCategory && matchQuery;
    });
  }, [stock, search, category]);

  const cartLines = useMemo(
    () =>
      stock
        .filter((item) => (cart[item.id] ?? 0) > 0)
        .map((item) => ({ ...item, quantity: cart[item.id] })),
    [stock, cart],
  );
  const itemCount = cartLines.reduce((sum, item) => sum + item.quantity, 0);
  const total = cartLines.reduce(
    (sum, item) => sum + item.quantity * item.unitPrice,
    0,
  );
  const totalExpenses = countedExpenseTotal(expenses);
  const expectedCash = calculateExpectedCash(initialShift.openingCash, totals.totalCashSales, totalExpenses);

  function addToCart(item: StockItem) {
    if (item.remaining <= 0) {
      toast.error(`Stok ${item.productName} sudah habis.`);
      return;
    }
    const current = cart[item.id] ?? 0;
    if (current >= item.remaining) {
      toast.error(`Sisa stok ${item.productName} hanya ${item.remaining}.`);
      return;
    }
    idempotencyKeyRef.current = null;
    setCart((previous) => ({ ...previous, [item.id]: current + 1 }));
  }

  function changeQuantity(item: StockItem, delta: number) {
    idempotencyKeyRef.current = null;
    setCart((previous) => {
      const current = previous[item.id] ?? 0;
      const next = Math.max(0, Math.min(item.remaining, current + delta));
      const updated = { ...previous };
      if (next <= 0) delete updated[item.id];
      else updated[item.id] = next;
      return updated;
    });
  }

  function clearCart() {
    idempotencyKeyRef.current = null;
    setCart({});
    toast.success("Pesanan dikosongkan.");
  }

  function openHoldModal() {
    if (cartLines.length === 0) return;
    if (heldTransactions.length >= MAX_HELD_TRANSACTIONS) {
      toast.error(
        `Maksimal ${MAX_HELD_TRANSACTIONS} transaksi ditunda sekaligus. Selesaikan atau hapus yang lama dulu.`,
      );
      return;
    }
    setHoldLabel("");
    setHoldNote("");
    setHoldModalOpen(true);
  }

  function confirmHoldTransaction(event: React.FormEvent) {
    event.preventDefault();
    if (cartLines.length === 0) {
      setHoldModalOpen(false);
      return;
    }
    const created = createHeldTransaction({
      items: cartLines.map((line) => ({
        shiftStockId: line.id,
        productName: line.productName,
        unitPrice: line.unitPrice,
        quantity: line.quantity,
      })),
      label: holdLabel,
      note: holdNote,
      nextSequence: nextHeldSequence,
    });
    saveHeldTransactions(initialShift.id, [created, ...heldTransactions]);
    idempotencyKeyRef.current = null;
    setCart({});
    setHoldModalOpen(false);
    setCartOpen(false);
    toast.success(`Transaksi "${created.label}" ditunda.`);
  }

  function handleResumeClick(held: HeldTransaction) {
    if (itemCount > 0) {
      setPendingResumeId(held.id);
      return;
    }
    resumeHeldTransaction(held, "replace");
  }

  function resumeHeldTransaction(
    held: HeldTransaction,
    mode: "replace" | "swap",
  ) {
    const resolved = resolveHeldTransactionToCart(held, stock);
    if (resolved.restoredItemCount === 0) {
      toast.error(
        `Semua produk pada "${held.label}" sudah habis. Hapus pesanan ditunda ini atau tunggu restock.`,
      );
      setPendingResumeId(null);
      return;
    }

    if (mode === "swap" && cartLines.length > 0) {
      const parkedCurrent = createHeldTransaction({
        items: cartLines.map((line) => ({
          shiftStockId: line.id,
          productName: line.productName,
          unitPrice: line.unitPrice,
          quantity: line.quantity,
        })),
        nextSequence: nextHeldSequence,
      });
      saveHeldTransactions(initialShift.id, [
        parkedCurrent,
        ...heldTransactions.filter((item) => item.id !== held.id),
      ]);
      setHeldSequenceOffset((offset) => offset + 1);
    } else {
      saveHeldTransactions(
        initialShift.id,
        heldTransactions.filter((item) => item.id !== held.id),
      );
      setHeldSequenceOffset((offset) => offset + 1);
    }

    idempotencyKeyRef.current = null;
    setCart(resolved.cart);
    setPendingResumeId(null);
    setHeldListOpen(false);

    if (
      resolved.adjustedItems.length > 0 ||
      resolved.unavailableItems.length > 0
    ) {
      const notes: string[] = [];
      if (resolved.adjustedItems.length > 0) {
        notes.push(
          resolved.adjustedItems
            .map(
              (item) =>
                `${item.productName} (${item.requested}→${item.available})`,
            )
            .join(", "),
        );
      }
      if (resolved.unavailableItems.length > 0) {
        notes.push(`habis: ${resolved.unavailableItems.join(", ")}`);
      }
      toast.warning(
        `Pesanan "${held.label}" dilanjutkan dengan penyesuaian stok: ${notes.join("; ")}.`,
      );
      return;
    }

    toast.success(`Pesanan "${held.label}" dilanjutkan.`);
  }

  function deleteHeldTransaction(held: HeldTransaction) {
    saveHeldTransactions(
      initialShift.id,
      heldTransactions.filter((item) => item.id !== held.id),
    );
    setHeldSequenceOffset((offset) => offset + 1);
    if (pendingResumeId === held.id) {
      setPendingResumeId(null);
    }
    toast.success(`Transaksi ditunda "${held.label}" dihapus.`);
  }

  function openPayment() {
    if (itemCount === 0 || paying) return;
    idempotencyKeyRef.current = null;
    const defaultMethod =
      paymentMethods.find((method) => method.kind === "CASH") ??
      paymentMethods[0] ??
      null;
    setSelectedPaymentMethodId(defaultMethod?.id ?? null);
    setPaymentMethod(
      defaultMethod
        ? defaultMethod.kind === "CASH"
          ? "CASH"
          : "QRIS"
        : "CASH",
    );
    setCashReceived(total);
    setSplitMode(false);
    setSplitCash(0);
    setQrisReference("");
    setQrisPhotoKey(null);
    setPaymentError(null);
    setPaymentOpen(true);
    setCartOpen(false);
  }

  function startSplit() {
    idempotencyKeyRef.current = null;
    if (selectedPaymentMethod?.kind !== "NON_CASH") {
      setSelectedPaymentMethodId(nonCashMethods[0]?.id ?? null);
    }
    setPaymentMethod("QRIS");
    setSplitMode(true);
    setPaymentError(null);
  }

  async function handlePayment() {
    if (paying || itemCount === 0) return;
    if (splitMode && !splitValid) {
      setPaymentError(
        splitCash >= total
          ? "Bagian tunai harus kurang dari total. Kalau semuanya tunai, pilih Tunai."
          : "Isi dulu bagian yang dibayar tunai.",
      );
      return;
    }
    if (paymentMethod === "CASH" && cashReceived < total) {
      setPaymentError("Uang tunai yang diterima belum cukup.");
      return;
    }
    if (requiresReference && !qrisReference.trim()) {
      setPaymentError(
        `Nomor referensi wajib diisi untuk ${selectedPaymentMethod?.name ?? "pembayaran ini"}.`,
      );
      return;
    }
    if (requiresProofPhoto && !qrisPhotoKey) {
      setPaymentError(
        `Foto bukti pembayaran wajib diunggah untuk ${selectedPaymentMethod?.name ?? "QRIS"}.`,
      );
      return;
    }

    setPaying(true);
    setPaymentError(null);

    const idempotencyKey =
      idempotencyKeyRef.current ?? crypto.randomUUID();
    idempotencyKeyRef.current = idempotencyKey;

    const result = await apiRequest<SaleResponse>(
      `/api/shifts/${initialShift.id}/transactions`,
      {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        json: {
          items: cartLines.map((item) => ({
            shiftStockId: item.id,
            quantity: item.quantity,
          })),
          paymentMethod,
          paymentMethodId: selectedPaymentMethod?.id ?? undefined,
          cashReceived:
            paymentMethod === "CASH" ? cashReceived : total,
          splitCashAmount: splitMode ? splitCash : undefined,
          qrisReference:
            paymentMethod === "QRIS" && qrisReference.trim()
              ? qrisReference.trim()
              : undefined,
          qrisPhotoKey:
            paymentMethod === "QRIS" && qrisPhotoKey
              ? qrisPhotoKey
              : undefined,
        },
      },
    );

    if (!result.ok) {
      // Error jaringan/server bisa terjadi setelah commit; pertahankan kunci
      // agar retry aman. Error validasi/konflik memaksa input berubah, jadi
      // percobaan berikutnya layak memakai kunci baru.
      if (result.status !== 0 && result.status < 500) {
        idempotencyKeyRef.current = null;
      }
      setPaymentError(
        result.fields?.splitCashAmount ??
          result.fields?.qrisPhotoKey ??
          result.fields?.qrisReference ??
          result.error,
      );
      setPaying(false);
      // Stok bisa baru saja terjual oleh teman; tampilkan sisa terbaru.
      if (isShared && result.status === 409) router.refresh();
      return;
    }

    idempotencyKeyRef.current = null;
    const sale = result.data;
    const transaction: ShiftTransaction = {
      id: sale.transaction.id,
      staffName: me?.name ?? "",
      invoiceNumber: sale.transaction.invoiceNumber,
      paymentMethod: sale.transaction.paymentMethod,
      paymentMethodName: sale.transaction.paymentMethodName ?? null,
      total: sale.transaction.total,
      splitCashAmount: sale.transaction.splitCashAmount,
      cashReceived: sale.transaction.cashReceived,
      changeAmount: sale.transaction.changeAmount,
      qrisReference: sale.transaction.qrisReference,
      qrisPhotoKey: sale.transaction.qrisPhotoKey,
      qrisStatus: sale.transaction.qrisStatus,
      qrisReviewNote: null,
      originalPaymentMethod: null,
      paymentMethodChangedAt: null,
      paymentMethodChangeReason: null,
      paymentMethodChangeCount: 0,
      paymentMethodChangedFrom: null,
      note: null,
      status: "COMPLETED",
      voidReason: null,
      voidedAt: null,
      createdAt: sale.transaction.createdAt,
      items: sale.items.map((item) => ({
        productName: item.productName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        subtotal: item.subtotal,
      })),
    };

    setStock((previous) =>
      previous.map((item) => {
        const sold =
          sale.items.find((saleItem) => saleItem.shiftStockId === item.id)
            ?.quantity ?? 0;
        if (!sold) return item;
        return {
          ...item,
          soldQty: item.soldQty + sold,
          remaining: Math.max(0, item.remaining - sold),
        };
      }),
    );

    setTotals((previous) => ({
      ...previous,
      totalSales: previous.totalSales + sale.transaction.total,
      totalCashSales:
        previous.totalCashSales + cashPartOf(sale.transaction),
      totalQrisSales:
        previous.totalQrisSales + nonCashPartOf(sale.transaction),
      totalTransactions: previous.totalTransactions + 1,
      totalItemsSold:
        previous.totalItemsSold +
        sale.items.reduce((sum, item) => sum + item.quantity, 0),
    }));
    setRecentTransactions((previous) => [transaction, ...previous].slice(0, 8));
    setCart({});
    setPaymentOpen(false);
    setPaying(false);
    setQrisPhotoKey(null);
    setSuccessPayment({
      invoiceNumber: sale.transaction.invoiceNumber,
      total: sale.transaction.total,
      splitCashAmount: sale.transaction.splitCashAmount,
      paymentMethod: sale.transaction.paymentMethod,
      paymentMethodName: sale.transaction.paymentMethodName,
      cashReceived: sale.transaction.cashReceived,
      changeAmount: sale.transaction.changeAmount,
      qrisReference: sale.transaction.qrisReference,
    });
  }

  function finishSuccess() {
    setSuccessPayment(null);
    window.setTimeout(() => searchRef.current?.focus(), 120);
  }

  function handlePaymentMethodChanged(result: PaymentMethodCorrectionResult) {
    setRecentTransactions((previous) =>
      previous.map((transaction) =>
        transaction.id === result.transaction.id
          ? { ...transaction, ...result.transaction }
          : transaction,
      ),
    );
    setTotals((previous) => ({ ...previous, ...result.totals }));
  }

  function receiveKey(allocationId: string, productId: string) {
    return `${allocationId}:${productId}`;
  }

  function openRestockRequest() {
    setRequestQty({});
    setRequestMaterialQty({});
    setRequestNote("");
    setRequestError(null);
    setRestockRequestOpen(true);
  }

  function openReceiveRestock() {
    const nextQty: Record<string, string> = {};
    for (const allocation of pendingRestocks) {
      for (const item of allocation.items) {
        nextQty[receiveKey(allocation.id, item.productId)] = String(
          item.allocatedQty,
        );
      }
      for (const material of allocation.materials) {
        nextQty[receiveKey(allocation.id, `material:${material.rawMaterialId}`)] =
          String(material.sentQty);
      }
    }
    setReceiveQty(nextQty);
    setReceiveNotes({});
    setReceiveError(null);
    setReceiveOpen(true);
  }

  async function submitRestockRequest() {
    if (requestSending) return;
    const items = allowedRestockProducts
      .filter((product) => (requestQty[product.id] ?? 0) > 0)
      .map((product) => ({
        productId: product.id,
        requestedQty: requestQty[product.id],
      }));
    const materials = allowedRestockMaterials
      .filter((material) => (requestMaterialQty[material.id] ?? 0) > 0)
      .map((material) => ({
        rawMaterialId: material.id,
        requestedQty: requestMaterialQty[material.id] * outletUnit(material).factor,
      }));
    if (items.length === 0 && materials.length === 0) {
      setRequestError(
        "Pilih minimal satu produk atau barang pendukung dan jumlahnya.",
      );
      return;
    }

    setRequestSending(true);
    setRequestError(null);
    const result = await apiRequest<{ restockRequest: { id: string } }>(
      `/api/shifts/${initialShift.id}/restock-requests`,
      {
        method: "POST",
        json: {
          items,
          materials,
          note: requestNote.trim() || undefined,
        },
      },
    );
    setRequestSending(false);

    if (!result.ok) {
      setRequestError(result.fields?.items ?? result.error);
      return;
    }

    toast.success("Permintaan restock terkirim ke admin.");
    setRestockRequestOpen(false);
    setRequestQty({});
    setRequestMaterialQty({});
    setRequestNote("");
  }

  async function confirmRestock(allocation: PendingRestock) {
    if (receivingId) return;

    const discrepancies: {
      productId: string;
      reportedQty: number;
      note?: string;
    }[] = [];
    for (const item of allocation.items) {
      const raw = receiveQty[receiveKey(allocation.id, item.productId)];
      const parsed = raw && raw.trim() !== "" ? Number(raw.trim()) : item.allocatedQty;
      if (!Number.isInteger(parsed) || parsed < 0) {
        setReceiveError(
          `Jumlah fisik ${item.productName} harus bilangan bulat 0 atau lebih.`,
        );
        return;
      }
      if (parsed !== item.allocatedQty) {
        discrepancies.push({
          productId: item.productId,
          reportedQty: parsed,
          note: receiveNotes[allocation.id]?.trim() || undefined,
        });
      }
    }
    const materialDiscrepancies: {
      rawMaterialId: string;
      reportedQty: number;
      note?: string;
    }[] = [];
    for (const material of allocation.materials) {
      const raw =
        receiveQty[
          receiveKey(allocation.id, `material:${material.rawMaterialId}`)
        ];
      const parsed =
        raw && raw.trim() !== "" ? Number(raw.trim()) : material.sentQty;
      if (!Number.isInteger(parsed) || parsed < 0) {
        setReceiveError(
          `Jumlah fisik ${material.materialName} harus bilangan bulat 0 atau lebih.`,
        );
        return;
      }
      if (parsed !== material.sentQty) {
        materialDiscrepancies.push({
          rawMaterialId: material.rawMaterialId,
          reportedQty: parsed,
          note: receiveNotes[allocation.id]?.trim() || undefined,
        });
      }
    }

    setReceivingId(allocation.id);
    setReceiveError(null);
    const result = await apiRequest<ConfirmRestockResponse>(
      `/api/shifts/${initialShift.id}/restocks/${allocation.id}/confirm`,
      {
        method: "POST",
        json: { discrepancies, materialDiscrepancies },
      },
    );
    setReceivingId(null);

    if (!result.ok) {
      setReceiveError(result.error);
      return;
    }

    setStock(
      result.data.stock.map((row) => ({
        ...row,
        totalStock: row.openingStock + row.restockedQty,
      })),
    );
    const remaining = pendingRestocks.filter(
      (pending) => pending.id !== allocation.id,
    );
    setHandledRestockIds((current) => [...current, allocation.id]);
    if (remaining.length === 0) setReceiveOpen(false);
    const hasDiscrepancy =
      discrepancies.length > 0 || materialDiscrepancies.length > 0;
    toast.success(
      hasDiscrepancy
        ? "Restock diterima dengan catatan selisih. Admin akan meninjau."
        : "Restock diterima. Stok kasir sudah ditambah.",
    );
  }

  function requestCloseShift() {
    setCloseConfirmOpen(true);
  }

  const cashSuggestions = useMemo(() => {
    if (total <= 0) return [];
    const rounded = [
      total,
      Math.ceil(total / 5_000) * 5_000,
      Math.ceil(total / 10_000) * 10_000,
      Math.ceil(total / 20_000) * 20_000,
      Math.ceil(total / 50_000) * 50_000,
      Math.ceil(total / 100_000) * 100_000,
    ];
    return [...new Set(rounded)].slice(0, 6);
  }, [total]);
  const splitValid = splitCash > 0 && splitCash < total;
  const splitSuggestions = [5_000, 10_000, 20_000, 50_000, 100_000]
    .filter((amount) => amount < total)
    .slice(-3);

  return (
    <div className="min-h-dvh bg-canvas">
      <Modal open={expensesOpen} onClose={() => setExpensesOpen(false)} title="Catat pengeluaran">
        <ShiftExpenses
          expenses={expenses}
          shiftId={initialShift.id}
          categories={expenseCategories}
          showCreator={initialShift.members.length > 1}
          onAdded={(expense) => setExpenses((previous) => [expense, ...previous])}
          onCancelled={(expenseId) =>
            setExpenses((previous) =>
              previous.filter((expense) => expense.id !== expenseId),
            )
          }
        />
      </Modal>
      <header className="sticky top-0 z-30 border-b border-line/80 bg-canvas/95 backdrop-blur-xl">
        <div className="mx-auto max-w-[1320px] px-3 sm:px-6 lg:px-8">
          <div className="flex h-[64px] items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <Link
                href="/dashboard"
                aria-label="Kembali ke beranda"
                className="grid size-9 shrink-0 place-items-center rounded-full border border-line bg-white text-muted-foreground transition hover:border-[#d8c5b4] hover:text-ink"
              >
                <ArrowLeft className="size-4" />
              </Link>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="relative flex size-1.5">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-leaf opacity-50" />
                    <span className="relative inline-flex size-1.5 rounded-full bg-leaf" />
                  </span>
                  <p className="text-xs font-bold tracking-[0.12em] text-leaf uppercase">
                    Shift aktif
                  </p>
                </div>
                <p className="mt-0.5 flex items-center gap-1 truncate font-display text-[15px] leading-tight font-bold text-ink sm:text-base">
                  <Store className="hidden size-3.5 shrink-0 text-brand sm:block" />
                  {initialShift.branch.name}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="mr-2 hidden items-center gap-5 border-r border-line pr-5 xl:flex">
                <div>
                  <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    Omzet shift
                  </p>
                  <p className="mt-0.5 text-[15px] font-bold text-ink">
                    {formatRupiah(totals.totalSales)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    Transaksi
                  </p>
                  <p className="mt-0.5 text-[15px] font-bold text-ink">
                    {totals.totalTransactions}×
                  </p>
                </div>
              </div>

              <Button variant="secondary" size="sm" onClick={() => setExpensesOpen(true)}>
                Pengeluaran
              </Button>
              <button
                type="button"
                onClick={() => {
                  setPendingResumeId(null);
                  setHeldListOpen(true);
                }}
                className={cn(
                  "relative grid size-9 place-items-center rounded-full border transition",
                  heldTransactions.length > 0
                    ? "border-[#f0c97a] bg-sun-soft text-[#8a6107] hover:border-[#e0b35c]"
                    : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
                )}
                aria-label="Lihat transaksi ditunda"
                title="Transaksi ditunda"
              >
                <Clock className="size-4" />
                {heldTransactions.length > 0 ? (
                  <span className="absolute -top-1 -right-1 grid size-[18px] place-items-center rounded-full bg-[#b45309] text-xs font-bold text-white">
                    {Math.min(heldTransactions.length, 9)}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                className="relative grid size-9 place-items-center rounded-full border border-line bg-white text-muted-foreground transition hover:border-[#d8c5b4] hover:text-ink"
                aria-label="Lihat transaksi shift"
              >
                <ReceiptText className="size-4" />
                {recentTransactions.length > 0 ? (
                  <span className="absolute -top-1 -right-1 grid size-[18px] place-items-center rounded-full bg-brand text-xs font-bold text-white">
                    {Math.min(recentTransactions.length, 9)}
                  </span>
                ) : null}
              </button>
              <Button
                variant="secondary"
                size="sm"
                onClick={requestCloseShift}
                className="h-9 border-[#e7cdbd] bg-white px-2.5 text-[#8d5f4b] hover:bg-[#fff3ea] sm:px-3"
              >
                <Wallet className="size-3.5" />
                <span className="hidden sm:inline">Tutup shift</span>
                <span className="sm:hidden">Tutup</span>
              </Button>
            </div>
          </div>

          <div className="no-scrollbar -mx-3 flex items-center gap-4 overflow-x-auto border-t border-line/60 px-3 py-2 sm:-mx-6 sm:px-6 lg:hidden">
            <MobileStat label="Omzet" value={formatRupiah(totals.totalSales)} />
            <MobileStat label="Transaksi" value={`${totals.totalTransactions}×`} />
            <MobileStat label="Kas seharusnya" value={formatRupiah(expectedCash)} />
            <MobileStat label="Dibuka" value={formatTime(initialShift.openedAt)} />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1320px] px-3 pt-4 pb-28 sm:px-6 lg:px-8 lg:pt-6 lg:pb-8">
        {pendingRestocks.length > 0 ? (
          <button
            type="button"
            onClick={openReceiveRestock}
            className="mb-4 flex w-full items-start gap-3 rounded-2xl border border-[#f0c97a] bg-sun-soft px-3.5 py-3 text-left transition hover:border-[#e0b35c] sm:px-4"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-[#a77505] shadow-sm">
              <BellRing className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-[#81631b]">
                Ada {pendingRestocks.length} kiriman restock menunggu diterima
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-[#8a6107]">
                Ketuk untuk cek fisik dan konfirmasi. Stok kasir baru bertambah
                setelah kamu menerima kiriman.
              </span>
            </span>
            <span className="shrink-0 rounded-full bg-[#8a6107] px-2.5 py-1 text-xs font-bold text-white">
              Terima
            </span>
          </button>
        ) : null}

        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between lg:mb-5">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-[clamp(1.5rem,3.6vw,2rem)] leading-tight font-extrabold tracking-[-0.03em] text-ink">
                Pilih produk
              </h1>
              <Badge tone="brand" className="hidden sm:inline-flex">
                {stock.length} produk
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
              Ketuk produk untuk menambah pesanan. Stok langsung menyesuaikan.
            </p>
            {isShared ? (
              <p className="mt-1 text-xs font-semibold text-ink sm:hidden">
                Dijaga {memberNames}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={openRestockRequest}
              className="min-h-10 border-[#e7cdbd] bg-white text-[#8d5f4b] hover:bg-[#fff3ea]"
            >
              <PackagePlus className="size-3.5" />
              Minta restock
            </Button>
            {me && !me.isOpener ? (
              <LeaveShiftButton
                shiftId={initialShift.id}
                unsavedCount={heldTransactions.length + (itemCount > 0 ? 1 : 0)}
              />
            ) : null}
            <div className="hidden items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted-foreground sm:flex">
              <Sparkles className="size-3.5 text-brand" />
              {memberNames} · buka {formatTime(initialShift.openedAt)}
            </div>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          <div className="min-w-0">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-[#ab9685]" />
              <Input
                ref={searchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari snack atau minuman..."
                className="h-[52px] rounded-2xl border-transparent bg-white pl-11 text-base shadow-card focus:border-brand sm:text-sm"
                aria-label="Cari produk"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute top-1/2 right-2.5 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-[#f5ece2] hover:text-ink"
                  aria-label="Hapus pencarian"
                >
                  <X className="size-4" />
                </button>
              ) : null}
            </div>

            <div className="no-scrollbar -mx-3 mt-3 flex gap-2 overflow-x-auto px-3 pb-0.5 sm:mx-0 sm:px-0">
              {categories.map((item) => {
                const active = category === item;
                const count =
                  item === "Semua"
                    ? stock.length
                    : stock.filter((product) => product.category === item).length;
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setCategory(item)}
                    className={cn(
                      "flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-semibold transition",
                      active
                        ? "border-espresso bg-espresso text-white shadow-sm"
                        : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
                    )}
                  >
                    {item === "Semua" ? null : (
                      <span className="text-sm">
                        {categoryMeta(item).emoji}
                      </span>
                    )}
                    {item}
                    <span
                      className={cn(
                        "grid min-w-5 place-items-center rounded-full px-1.5 text-xs",
                        active
                          ? "bg-white/15 text-white/80"
                          : "bg-[#f5ede4] text-[#8c7664]",
                      )}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {filteredStock.length > 0 ? (
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 xl:grid-cols-4">
                {filteredStock.map((item) => {
                  const meta = categoryMeta(item.category);
                  const quantity = cart[item.id] ?? 0;
                  const soldOut = item.remaining <= 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={soldOut}
                      onClick={() => addToCart(item)}
                      className={cn(
                        "group relative flex min-h-[160px] flex-col overflow-hidden rounded-2xl border bg-white p-3 text-left shadow-[0_2px_10px_-6px_rgba(58,38,22,0.12)] transition-all duration-150 active:scale-[0.975] disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-[168px] sm:p-3.5",
                        quantity > 0
                          ? "border-brand ring-2 ring-brand/10"
                          : "border-line hover:border-[#d8c5b4] hover:shadow-md",
                      )}
                    >
                      <div className="flex items-start justify-between">
                        <span className="grid size-9 place-items-center rounded-xl bg-[#f8f1e7] text-lg sm:size-10 sm:text-xl">
                          {meta.emoji}
                        </span>
                        {quantity > 0 ? (
                          <span className="grid size-7 place-items-center rounded-full bg-brand text-xs font-bold text-white shadow-sm animate-pop">
                            {quantity}
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "grid size-7 place-items-center rounded-full border border-line bg-[#fffaf3] text-[#a8917d] transition group-hover:border-brand group-hover:bg-brand group-hover:text-white",
                              soldOut && "opacity-40",
                            )}
                          >
                            <Plus className="size-3.5" />
                          </span>
                        )}
                      </div>

                      <div className="mt-2.5 min-w-0">
                        <p className="line-clamp-2 text-sm leading-snug font-semibold text-ink sm:text-base">
                          {item.productName}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {item.category}
                        </p>
                      </div>

                      <div className="mt-auto flex w-full items-end justify-between gap-1 pt-3">
                        <span className="text-sm font-extrabold tracking-[-0.01em] text-ink sm:text-base">
                          {formatRupiah(item.unitPrice)}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-xs leading-none font-bold",
                            soldOut
                              ? "bg-berry-soft text-berry"
                              : item.remaining <= 3
                                ? "bg-sun-soft text-[#8a6107]"
                                : "bg-[#f5ede4] text-[#846d59]",
                          )}
                        >
                          {soldOut ? "Habis" : `Sisa ${item.remaining}`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="mt-4">
                <EmptyState
                  icon={<PackageOpen className="size-5" />}
                  title="Produk tidak ditemukan"
                  description="Coba kata kunci lain atau pilih kategori yang berbeda."
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSearch("");
                        setCategory("Semua");
                      }}
                    >
                      Tampilkan semua produk
                    </Button>
                  }
                />
              </div>
            )}

            <div className="mt-5 rounded-2xl border border-dashed border-[#dcc9b6] bg-[#fffaf3] px-4 py-3">
              <div className="flex items-start gap-2.5">
                <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-white text-brand shadow-sm">
                  <CircleAlert className="size-3.5" />
                </span>
                <p className="text-xs leading-relaxed text-[#907967] sm:text-sm">
                  Stok di layar mengikuti transaksi yang tercatat. Kalau ada
                  perubahan stok mendadak, tutup shift dan cek kembali bersama
                  admin.
                </p>
              </div>
            </div>
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-[88px]">
              <div className="card overflow-hidden">
                <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5">
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-base font-bold text-ink">
                      Pesanan
                    </h2>
                    <span className="grid min-w-5 place-items-center rounded-full bg-brand-soft px-1.5 py-0.5 text-xs font-bold text-brand-dark">
                      {itemCount}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    {heldTransactions.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPendingResumeId(null);
                          setHeldListOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-sun-soft px-2 py-0.5 text-xs font-bold text-[#8a6107] transition hover:bg-[#f9e7b8]"
                      >
                        <Clock className="size-3" />
                        {heldTransactions.length} ditunda
                      </button>
                    ) : null}
                    {itemCount > 0 ? (
                      <button
                        type="button"
                        onClick={clearCart}
                        className="text-xs font-semibold text-muted-foreground transition hover:text-berry"
                      >
                        Kosongkan
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="max-h-[calc(100dvh-390px)] min-h-[230px] overflow-y-auto">
                  {cartLines.length > 0 ? (
                    <div className="divide-y divide-line/70 px-4">
                      {cartLines.map((line) => (
                        <CartLine
                          key={line.id}
                          line={line}
                          onChange={(delta) => changeQuantity(line, delta)}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="flex min-h-[230px] flex-col items-center justify-center px-5 py-8 text-center">
                      <span className="grid size-12 place-items-center rounded-2xl bg-[#f8f1e8] text-[#b29a86]">
                        <ShoppingBag className="size-5" />
                      </span>
                      <p className="mt-3 text-sm font-bold text-ink">
                        Belum ada pesanan
                      </p>
                      <p className="mt-1 max-w-[220px] text-sm leading-relaxed text-muted-foreground">
                        Ketuk produk di sebelah kiri untuk memulai transaksi.
                      </p>
                    </div>
                  )}
                </div>

                <div className="border-t border-line/80 bg-[#fffaf3] px-4 py-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">
                      Total · {itemCount} item
                    </span>
                    <span className="font-display text-xl font-extrabold tracking-[-0.02em] text-ink">
                      {formatRupiah(total)}
                    </span>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <Button
                      variant="secondary"
                      size="lg"
                      className="shrink-0 px-3.5"
                      onClick={openHoldModal}
                      disabled={itemCount === 0}
                      title="Tunda transaksi ini sementara"
                    >
                      <PauseCircle className="size-4" />
                      Tunda
                    </Button>
                    <Button
                      size="lg"
                      className="flex-1"
                      onClick={openPayment}
                      disabled={itemCount === 0}
                    >
                      <Banknote className="size-4.5" />
                      Bayar sekarang
                    </Button>
                  </div>
                  <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                    <CheckCircle2 className="size-3 text-leaf" />
                    Tunai & QRIS tersedia
                  </p>
                </div>
              </div>

              {recentTransactions.length > 0 ? (
                <div className="mt-3 rounded-2xl border border-line bg-white px-4 py-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-ink">
                      Transaksi terakhir
                    </p>
                    <button
                      type="button"
                      onClick={() => setHistoryOpen(true)}
                      className="text-xs font-semibold text-brand hover:text-brand-dark"
                    >
                      Lihat semua
                    </button>
                  </div>
                  <div className="mt-2 space-y-2">
                    {recentTransactions.slice(0, 2).map((transaction) => (
                      <div
                        key={transaction.id}
                        className="flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-ink">
                            {transaction.items
                              .map((item) => item.productName)
                              .join(", ")}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {formatTime(transaction.createdAt)} ·{" "}
                            {paymentLabel(transaction)}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs font-bold text-ink">
                          {formatRupiah(transaction.total)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      </div>

      {/* Mobile cart bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 px-3 pt-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden">
        <div className="mx-auto flex max-w-xl items-center gap-2.5">
          <button
            type="button"
            onClick={() => itemCount > 0 && setCartOpen(true)}
            disabled={itemCount === 0}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1 py-1 text-left disabled:opacity-60"
          >
            <span className="relative grid size-10 shrink-0 place-items-center rounded-xl bg-[#f7efe6] text-[#8b725d]">
              <ShoppingBag className="size-4.5" />
              {itemCount > 0 ? (
                <span className="absolute -top-1 -right-1 grid min-w-4.5 place-items-center rounded-full bg-brand px-1 py-0.5 text-xs font-bold text-white">
                  {itemCount}
                </span>
              ) : null}
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-muted-foreground">
                {itemCount > 0 ? `${itemCount} item · Lihat pesanan` : "Total pesanan"}
              </span>
              <span className="block truncate font-display text-lg leading-tight font-bold text-ink">
                {formatRupiah(total)}
              </span>
            </span>
          </button>
          <Button
            size="lg"
            className="h-11 shrink-0 px-5"
            onClick={openPayment}
            disabled={itemCount === 0}
          >
            Bayar
            <ArrowRight className="size-4" />
          </Button>
        </div>
      </div>

      {/* Cart modal */}
      <Modal
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title="Pesanan saat ini"
        description={`${itemCount} item siap dibayar`}
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="lg"
              className="shrink-0 px-3.5"
              onClick={openHoldModal}
              disabled={itemCount === 0}
            >
              <PauseCircle className="size-4" />
              Tunda
            </Button>
            <Button
              size="lg"
              className="flex-1"
              onClick={openPayment}
              disabled={itemCount === 0}
            >
              <Banknote className="size-4.5" />
              Bayar {formatRupiah(total)}
            </Button>
          </div>
        }
      >
        {cartLines.length > 0 ? (
          <div className="divide-y divide-line/70">
            {cartLines.map((line) => (
              <CartLine
                key={line.id}
                line={line}
                onChange={(delta) => changeQuantity(line, delta)}
                mobile
              />
            ))}
            <div className="flex items-center justify-between pt-4">
              <span className="text-sm font-semibold text-muted-foreground">
                Total pembayaran
              </span>
              <span className="font-display text-2xl font-extrabold text-ink">
                {formatRupiah(total)}
              </span>
            </div>
          </div>
        ) : (
          <EmptyState
            icon={<ShoppingBag className="size-5" />}
            title="Keranjang kosong"
            description="Pilih produk terlebih dahulu."
          />
        )}
      </Modal>

      {/* Payment modal */}
      <Modal
        open={paymentOpen}
        onClose={() => {
          if (!paying) {
            setPaymentOpen(false);
            setPaymentError(null);
          }
        }}
        title="Pembayaran"
        description={`${itemCount} item · ${initialShift.branch.name}`}
        size="sm"
        footer={
          <Button
            size="lg"
            className="w-full"
            onClick={handlePayment}
            loading={paying}
            disabled={
              itemCount === 0 ||
              (paymentMethod === "CASH" && cashReceived < total) ||
              (splitMode && !splitValid) ||
              (requiresProofPhoto && !qrisPhotoKey) ||
              (requiresReference && !qrisReference.trim())
            }
          >
            <PaymentKindIcon
              kind={splitMode ? "SPLIT" : paymentMethod}
              className="size-4.5"
            />
            Bayar {formatRupiah(total)}
          </Button>
        }
      >
        <div className="space-y-5">
          <div className="rounded-2xl bg-espresso px-4 py-4 text-center text-white">
            <p className="text-xs font-semibold tracking-[0.1em] text-white/40 uppercase">
              Total tagihan
            </p>
            <p className="mt-1 font-display text-[2rem] leading-tight font-extrabold tracking-[-0.03em] text-white">
              {formatRupiah(total)}
            </p>
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold text-muted-foreground">
              Metode pembayaran
            </p>
            {paymentMethods.length > 0 ? (
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#f6eee5] p-1">
                {paymentMethods.map((method) => {
                  const active =
                    !splitMode && selectedPaymentMethod?.id === method.id;
                  const Icon = method.kind === "CASH" ? Banknote : QrCode;
                  return (
                    <button
                      key={method.id}
                      type="button"
                      onClick={() => {
                        idempotencyKeyRef.current = null;
                        setSplitMode(false);
                        setSelectedPaymentMethodId(method.id);
                        const nextKind =
                          method.kind === "CASH" ? "CASH" : "QRIS";
                        setPaymentMethod(nextKind);
                        setPaymentError(null);
                        if (nextKind === "CASH") {
                          setQrisPhotoKey(null);
                          if (cashReceived < total) setCashReceived(total);
                        }
                      }}
                      className={cn(
                        "flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold transition",
                        active
                          ? "bg-white text-ink shadow-sm"
                          : "text-muted-foreground hover:text-ink",
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="truncate">{method.name}</span>
                    </button>
                  );
                })}
                {canSplit ? (
                  <button
                    type="button"
                    onClick={startSplit}
                    aria-pressed={splitMode}
                    className={cn(
                      "flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold transition",
                      paymentMethods.length % 2 === 0 && "col-span-2",
                      splitMode
                        ? "bg-white text-ink shadow-sm"
                        : "text-muted-foreground hover:text-ink",
                    )}
                  >
                    <HandCoins className="size-4 shrink-0" />
                    <span className="truncate">
                      Campur (tunai +{" "}
                      {nonCashMethods.length === 1
                        ? nonCashMethods[0].name
                        : "non-tunai"}
                      )
                    </span>
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#f6eee5] p-1">
                {[
                  { value: "CASH" as const, label: "Tunai", icon: Banknote },
                  { value: "QRIS" as const, label: "QRIS", icon: QrCode },
                ].map((method) => {
                  const active = paymentMethod === method.value;
                  return (
                    <button
                      key={method.value}
                      type="button"
                      onClick={() => {
                        idempotencyKeyRef.current = null;
                        setPaymentMethod(method.value);
                        setPaymentError(null);
                        if (method.value === "CASH") {
                          setQrisPhotoKey(null);
                          if (cashReceived < total) setCashReceived(total);
                        }
                      }}
                      className={cn(
                        "flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition",
                        active
                          ? "bg-white text-ink shadow-sm"
                          : "text-muted-foreground hover:text-ink",
                      )}
                    >
                      <method.icon className="size-4" />
                      {method.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {splitMode ? (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="split-cash"
                  className="mb-2 block text-sm font-semibold text-muted-foreground"
                >
                  Bagian yang dibayar tunai
                </label>
                <MoneyInput
                  id="split-cash"
                  value={splitCash}
                  onValueChange={(value) => {
                    idempotencyKeyRef.current = null;
                    setSplitCash(value);
                    setPaymentError(null);
                  }}
                  size="lg"
                  autoFocus
                />
                {splitSuggestions.length > 0 ? (
                  <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                    {splitSuggestions.map((amount) => (
                      <button
                        key={amount}
                        type="button"
                        onClick={() => {
                          idempotencyKeyRef.current = null;
                          setSplitCash(amount);
                          setPaymentError(null);
                        }}
                        className={cn(
                          "min-h-11 rounded-lg border px-1.5 py-2 text-xs font-semibold transition",
                          splitCash === amount
                            ? "border-brand bg-brand-soft text-brand-dark"
                            : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4]",
                        )}
                      >
                        {formatRupiah(amount)}
                      </button>
                    ))}
                  </div>
                ) : null}
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Isi uang tunai yang masuk laci, setelah dikurangi kembalian.
                </p>
              </div>

              {nonCashMethods.length > 1 ? (
                <div>
                  <p className="mb-2 text-sm font-semibold text-muted-foreground">
                    Sisanya dibayar lewat
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {nonCashMethods.map((method) => (
                      <button
                        key={method.id}
                        type="button"
                        aria-pressed={selectedPaymentMethod?.id === method.id}
                        onClick={() => {
                          idempotencyKeyRef.current = null;
                          setSelectedPaymentMethodId(method.id);
                          setPaymentError(null);
                        }}
                        className={cn(
                          "min-h-11 truncate rounded-lg border px-2 text-sm font-semibold transition",
                          selectedPaymentMethod?.id === method.id
                            ? "border-brand bg-brand-soft text-brand-dark"
                            : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4]",
                        )}
                      >
                        {method.name}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div
                className={cn(
                  "flex items-center justify-between gap-2 rounded-xl px-3.5 py-3",
                  splitCash < total ? "bg-leaf-soft" : "bg-berry-soft",
                )}
              >
                <span
                  className={cn(
                    "text-sm font-semibold",
                    splitCash < total ? "text-leaf" : "text-berry",
                  )}
                >
                  {splitCash < total
                    ? `Sisa lewat ${selectedPaymentMethod?.name ?? "QRIS"}`
                    : "Tunai harus kurang dari total"}
                </span>
                {splitCash < total ? (
                  <span className="font-display text-lg font-extrabold text-leaf">
                    {formatRupiah(total - splitCash)}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}

          {paymentMethod === "CASH" ? (
            <>
              <div>
                <label className="mb-2 block text-sm font-semibold text-muted-foreground">
                  Uang tunai diterima
                </label>
                <MoneyInput
                  value={cashReceived}
                  onValueChange={(value) => {
                    idempotencyKeyRef.current = null;
                    setCashReceived(value);
                    setPaymentError(null);
                  }}
                  size="lg"
                  autoFocus
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void handlePayment();
                  }}
                />
                <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                  {cashSuggestions.map((amount) => {
                    const active = cashReceived === amount;
                    return (
                      <button
                        key={amount}
                        type="button"
                        onClick={() => {
                          idempotencyKeyRef.current = null;
                          setCashReceived(amount);
                          setPaymentError(null);
                        }}
                        className={cn(
                          "min-h-11 rounded-lg border px-1.5 py-2 text-xs font-semibold transition",
                          active
                            ? "border-brand bg-brand-soft text-brand-dark"
                            : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4]",
                        )}
                      >
                        {amount === total ? "Uang pas" : formatRupiah(amount)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className={cn(
                  "flex items-center justify-between rounded-xl px-3.5 py-3",
                  cashReceived >= total ? "bg-leaf-soft" : "bg-berry-soft",
                )}
              >
                <span
                  className={cn(
                    "text-sm font-semibold",
                    cashReceived >= total ? "text-leaf" : "text-berry",
                  )}
                >
                  {cashReceived >= total ? "Kembalian" : "Uang masih kurang"}
                </span>
                <span
                  className={cn(
                    "font-display text-lg font-extrabold",
                    cashReceived >= total ? "text-leaf" : "text-berry",
                  )}
                >
                  {formatRupiah(Math.abs(cashReceived - total))}
                </span>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-line bg-[#f8f1e8] px-3.5 py-3.5 text-center">
                <span className="mx-auto grid size-10 place-items-center rounded-xl bg-white text-ink shadow-sm">
                  <QrCode className="size-5" />
                </span>
                <p className="mt-2 text-sm font-bold text-ink">
                  Pembayaran {selectedPaymentMethod?.name ?? "QRIS"}
                </p>
                {selectedPaymentMethod?.accountInfo ? (
                  <p className="mt-1.5 rounded-lg border border-line/80 bg-white px-3 py-2 text-xs font-semibold whitespace-pre-line text-ink">
                    {selectedPaymentMethod.accountInfo}
                  </p>
                ) : null}
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  Pastikan notifikasi dana masuk sudah muncul sebelum menekan
                  tombol bayar. Transaksi non-tunai akan dicocokkan admin dengan
                  mutasi rekening.
                </p>
                {selectedPaymentMethod &&
                selectedPaymentMethod.feePercentBps > 0 ? (
                  <p className="mt-1.5 text-xs font-semibold text-[#8a6107]">
                    Biaya admin / MDR{" "}
                    {formatFeePercent(selectedPaymentMethod.feePercentBps)} (est.{" "}
                    {formatRupiah(
                      calculatePaymentFee(
                        splitMode ? Math.max(0, total - splitCash) : total,
                        selectedPaymentMethod.feePercentBps,
                      ),
                    )}
                    )
                  </p>
                ) : null}
              </div>
              <div>
                <label
                  htmlFor="qris-reference"
                  className="mb-1.5 flex items-center justify-between text-sm font-semibold text-muted-foreground"
                >
                  <span>No. referensi / RRN</span>
                  <span className={requiresReference ? "text-berry" : "font-normal"}>
                    {requiresReference ? "Wajib" : "Opsional"}
                  </span>
                </label>
                <Input
                  id="qris-reference"
                  value={qrisReference}
                  onChange={(event) => {
                    idempotencyKeyRef.current = null;
                    setQrisReference(event.target.value);
                    setPaymentError(null);
                  }}
                  maxLength={64}
                  placeholder="mis. 412398001234 (dari bukti pelanggan/merchant)"
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void handlePayment();
                  }}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Isi 4–12 digit terakhir RRN / ID order agar admin mudah
                  mencocokkan mutasi.
                </p>
              </div>
              <ProofUploadInput
                value={qrisPhotoKey}
                onChange={(key) => {
                  idempotencyKeyRef.current = null;
                  setQrisPhotoKey(key);
                  setPaymentError(null);
                }}
                folder="qris"
                label={`Foto bukti ${selectedPaymentMethod?.name ?? "QRIS"} (${requiresProofPhoto ? "Wajib" : "Opsional"})`}
                hint="Ambil screenshot notifikasi dana masuk atau foto bukti pembayaran pelanggan."
                required={requiresProofPhoto}
                disabled={paying}
              />
            </div>
          )}

          {paymentError ? (
            <div className="flex items-start gap-2 rounded-xl border border-berry/15 bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{paymentError}</span>
            </div>
          ) : null}
        </div>
      </Modal>

      {/* Success modal */}
      <Modal
        open={Boolean(successPayment)}
        onClose={finishSuccess}
        title="Pembayaran berhasil"
        description="Transaksi sudah masuk ke shift ini."
        size="sm"
        footer={
          <Button size="lg" className="w-full" onClick={finishSuccess}>
            <Plus className="size-4" />
            Transaksi berikutnya
          </Button>
        }
      >
        {successPayment ? (
          <div className="text-center">
            <div className="mx-auto grid size-16 place-items-center rounded-full bg-leaf-soft">
              <CheckCircle2 className="size-8 text-leaf" />
            </div>
            <p className="mt-4 text-xs font-semibold tracking-[0.1em] text-muted-foreground uppercase">
              Total dibayar
            </p>
            <p className="mt-1 font-display text-[2.2rem] leading-tight font-extrabold tracking-[-0.03em] text-ink">
              {formatRupiah(successPayment.total)}
            </p>
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#f5ede4] px-2.5 py-1 text-xs font-semibold text-[#7d6552]">
              <PaymentKindIcon
                kind={paymentKind(successPayment)}
                className="size-3"
              />
              {paymentLabel(successPayment)}
            </div>

            <div className="mt-5 space-y-2 rounded-2xl bg-[#fff8ef] px-4 py-3.5 text-left">
              {successPayment.paymentMethod === "CASH" ? (
                <>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Uang diterima</span>
                    <span className="font-semibold text-ink">
                      {formatRupiah(successPayment.cashReceived)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Kembalian</span>
                    <span className="font-bold text-leaf">
                      {formatRupiah(successPayment.changeAmount)}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  {paymentKind(successPayment) === "SPLIT" ? (
                    <>
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground">
                          Tunai (masuk laci)
                        </span>
                        <span className="font-semibold text-ink">
                          {formatRupiah(cashPartOf(successPayment))}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground">
                          {successPayment.paymentMethodName ?? "QRIS"}
                        </span>
                        <span className="font-semibold text-ink">
                          {formatRupiah(nonCashPartOf(successPayment))}
                        </span>
                      </div>
                    </>
                  ) : null}
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">
                      Referensi QRIS
                    </span>
                    <span className="font-semibold text-ink">
                      {successPayment.qrisReference ?? "Belum diisi"}
                    </span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between border-t border-dashed border-[#e4d4c4] pt-2 text-xs">
                <span className="text-muted-foreground">No. invoice</span>
                <span className="font-semibold text-ink">
                  {successPayment.invoiceNumber}
                </span>
              </div>
            </div>

            <p className="mt-3 text-xs text-muted-foreground">
              Jangan lupa serahkan kembalian ke pelanggan.
            </p>
          </div>
        ) : null}
      </Modal>

      {/* Transaction history */}
      <Modal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Transaksi shift ini"
        description={`${totals.totalTransactions} transaksi · ${formatRupiah(totals.totalSales)}`}
        size="md"
      >
        {recentTransactions.length > 0 ? (
          <div className="divide-y divide-line/70">
            {recentTransactions.map((transaction) => (
              <div key={transaction.id} className="flex gap-2.5 py-3 first:pt-0">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-[#f7efe6] text-[#8b725d]">
                  <ReceiptText className="size-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">
                    {transaction.items
                      .map((item) => `${item.productName} ×${item.quantity}`)
                      .join(", ")}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatTime(transaction.createdAt)} ·{" "}
                    {transaction.invoiceNumber}
                    {initialShift.members.length > 1
                      ? ` · ${transaction.staffName}`
                      : ""}
                    {transaction.paymentMethod === "QRIS"
                      ? transaction.qrisReference
                        ? ` · Ref ${transaction.qrisReference}`
                        : " · Tanpa ref"
                      : ""}
                  </p>
                  <SplitPaymentBreakdown
                    payment={transaction}
                    className="mt-0.5 block text-xs text-muted-foreground"
                  />
                  {transaction.status === "COMPLETED" ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <PaymentMethodChangeBadge
                        originalPaymentMethod={
                          transaction.originalPaymentMethod
                        }
                        paymentMethod={transaction.paymentMethod}
                        splitCashAmount={transaction.splitCashAmount}
                        changedFrom={transaction.paymentMethodChangedFrom}
                        changedAt={transaction.paymentMethodChangedAt}
                        reason={transaction.paymentMethodChangeReason}
                        changeCount={transaction.paymentMethodChangeCount}
                      />
                      <ChangePaymentMethodDialog
                        shiftId={initialShift.id}
                        transaction={transaction}
                        nonCashMethods={nonCashMethods}
                        onChanged={handlePaymentMethodChanged}
                      />
                    </div>
                  ) : null}
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-bold text-ink">
                    {formatRupiah(transaction.total)}
                  </p>
                  <span className="mt-0.5 inline-flex rounded-full bg-[#f5ede4] px-1.5 py-0.5 text-xs font-bold text-[#816b59]">
                    {paymentLabel(transaction)}
                  </span>
                </div>
              </div>
            ))}
            {totals.totalTransactions > recentTransactions.length ? (
              <p className="pt-3 text-center text-xs text-muted-foreground">
                Menampilkan {recentTransactions.length} transaksi terbaru dari{" "}
                {totals.totalTransactions} transaksi.
              </p>
            ) : null}
          </div>
        ) : (
          <EmptyState
            icon={<ReceiptText className="size-5" />}
            title="Belum ada transaksi"
            description="Transaksi yang kamu catat akan muncul di sini."
          />
        )}
      </Modal>

      {/* Minta restock */}
      <Modal
        open={restockRequestOpen}
        onClose={() => {
          if (!requestSending) setRestockRequestOpen(false);
        }}
        title="Minta restock"
        description="Pilih produk atau barang pendukung yang habis. Admin akan mengirim kiriman ke shift ini."
        size="md"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setRestockRequestOpen(false)}
              disabled={requestSending}
            >
              Batal
            </Button>
            <Button
              className="flex-1"
              onClick={submitRestockRequest}
              loading={requestSending}
            >
              <PackagePlus className="size-4" />
              Kirim permintaan
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
            Permintaan hanya mengirim daftar barang. Stok baru bertambah setelah
            admin mengirim restock dan kamu mengonfirmasi terima.
          </div>
          <div className="max-h-[44dvh] space-y-2 overflow-y-auto pr-1">
            {allowedRestockProducts.map((product) => {
              const qty = requestQty[product.id] ?? 0;
              return (
                <div
                  key={product.id}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl border px-3 py-2.5",
                    qty > 0
                      ? "border-brand/30 bg-brand-soft/50"
                      : "border-line bg-white",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">
                      {product.name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {product.category} · {formatRupiah(product.sellPrice)}
                    </p>
                  </div>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={100000}
                    value={qty > 0 ? qty : ""}
                    onChange={(event) => {
                      const digits = event.target.value.replace(/\D/g, "");
                      setRequestQty((current) => ({
                        ...current,
                        [product.id]: digits ? Number(digits) : 0,
                      }));
                      setRequestError(null);
                    }}
                    placeholder="0"
                    aria-label={`Jumlah minta ${product.name}`}
                    className="h-10 w-16 shrink-0 rounded-lg px-2 text-right text-base sm:text-sm"
                  />
                </div>
              );
            })}
          </div>
          {allowedRestockMaterials.length > 0 ? (
            <div>
              <p className="mb-2 text-sm font-bold text-ink">
                Barang pendukung
              </p>
              <MaterialQtyEditor
                materials={allowedRestockMaterials}
                qty={requestMaterialQty}
                onQtyChange={(rawMaterialId, value) => {
                  setRequestMaterialQty((current) => ({
                    ...current,
                    [rawMaterialId]: value,
                  }));
                  setRequestError(null);
                }}
              />
            </div>
          ) : null}
          <Field label="Catatan untuk admin" htmlFor="restock-note" optional>
            <Textarea
              id="restock-note"
              value={requestNote}
              onChange={(event) => setRequestNote(event.target.value)}
              placeholder="mis. Es batu habis, minta tambah 2 pack"
              maxLength={300}
              className="min-h-[70px]"
            />
          </Field>
          {requestError ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{requestError}</span>
            </div>
          ) : null}
        </div>
      </Modal>

      {/* Konfirmasi terima restock */}
      <Modal
        open={receiveOpen}
        onClose={() => {
          if (!receivingId) setReceiveOpen(false);
        }}
        title="Konfirmasi terima restock"
        description="Cek fisik barang yang diterima. Stok kasir tetap memakai angka admin sampai selisih disetujui."
        size="md"
      >
        {pendingRestocks.length > 0 ? (
          <div className="space-y-4">
            {pendingRestocks.map((allocation) => (
              <div
                key={allocation.id}
                className="rounded-2xl border border-line bg-white p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-ink">
                      Kiriman {formatTime(allocation.createdAt)}
                    </p>
                    {allocation.note ? (
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        {allocation.note}
                      </p>
                    ) : null}
                  </div>
                  <Badge tone="warning" className="shrink-0">
                    {[
                      allocation.items.length > 0
                        ? `${allocation.items.length} produk`
                        : null,
                      allocation.materials.length > 0
                        ? `${allocation.materials.length} barang`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" + ")}
                  </Badge>
                </div>

                <div className="mt-3 space-y-2">
                  {allocation.items.map((item) => (
                    <div
                      key={item.productId}
                      className="flex items-center gap-2.5 rounded-xl border border-line/70 bg-[#fffaf3] px-2.5 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">
                          {item.productName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Kirim {item.allocatedQty} pcs
                        </p>
                      </div>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={100000}
                        value={
                          receiveQty[
                            receiveKey(allocation.id, item.productId)
                          ] ?? ""
                        }
                        onChange={(event) => {
                          setReceiveQty((current) => ({
                            ...current,
                            [receiveKey(allocation.id, item.productId)]:
                              event.target.value,
                          }));
                          setReceiveError(null);
                        }}
                        aria-label={`Fisik diterima ${item.productName}`}
                        className="h-10 w-20 shrink-0 rounded-lg px-2 text-right text-base sm:text-sm"
                      />
                    </div>
                  ))}
                  {allocation.materials.map((material) => (
                    <div
                      key={material.rawMaterialId}
                      className="flex items-center gap-2.5 rounded-xl border border-sun/30 bg-sun-soft/40 px-2.5 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">
                          {material.materialName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Kirim {formatOutletQty(material.sentQty, material)}{" "}
                          ({material.sentQty} {material.usageUnit})
                        </p>
                      </div>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={100000}
                        value={
                          receiveQty[
                            receiveKey(
                              allocation.id,
                              `material:${material.rawMaterialId}`,
                            )
                          ] ?? ""
                        }
                        onChange={(event) => {
                          setReceiveQty((current) => ({
                            ...current,
                            [receiveKey(
                              allocation.id,
                              `material:${material.rawMaterialId}`,
                            )]: event.target.value,
                          }));
                          setReceiveError(null);
                        }}
                        aria-label={`Fisik diterima ${material.materialName} (${material.usageUnit})`}
                        className="h-10 w-20 shrink-0 rounded-lg px-2 text-right text-base sm:text-sm"
                      />
                    </div>
                  ))}
                </div>

                <div className="mt-2.5">
                  <Input
                    value={receiveNotes[allocation.id] ?? ""}
                    onChange={(event) => {
                      setReceiveNotes((current) => ({
                        ...current,
                        [allocation.id]: event.target.value,
                      }));
                      setReceiveError(null);
                    }}
                    placeholder="Catatan selisih (opsional)"
                    maxLength={200}
                    aria-label="Catatan selisih restock"
                  />
                </div>

                <Button
                  className="mt-3 w-full"
                  onClick={() => confirmRestock(allocation)}
                  loading={receivingId === allocation.id}
                  disabled={Boolean(receivingId)}
                >
                  <CheckCircle2 className="size-4" />
                  Terima restock
                </Button>
              </div>
            ))}
            {receiveError ? (
              <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span>{receiveError}</span>
              </div>
            ) : null}
          </div>
        ) : (
          <EmptyState
            icon={<BellRing className="size-5" />}
            title="Tidak ada kiriman restock"
            description="Semua kiriman sudah diterima."
          />
        )}
      </Modal>

      {/* Hold transaction modal */}
      <Modal
        open={holdModalOpen}
        onClose={() => setHoldModalOpen(false)}
        title="Tunda transaksi"
        description={`${itemCount} item · ${formatRupiah(total)}`}
        size="sm"
      >
        <form onSubmit={confirmHoldTransaction} className="space-y-3.5">
          <div className="rounded-xl border border-line/80 bg-[#fffaf3] px-3.5 py-2.5 text-sm">
            <p className="font-semibold text-ink">
              {cartLines
                .map((line) => `${line.quantity}× ${line.productName}`)
                .join(", ")}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Stok belum dipotong sampai pesanan dilanjutkan dan dibayar.
            </p>
          </div>
          <Field
            label="Label / nama pembeli (opsional)"
            htmlFor="hold-tx-label"
            hint={`Kosongkan untuk label otomatis "Pesanan #${nextHeldSequence}".`}
          >
            <Input
              id="hold-tx-label"
              value={holdLabel}
              onChange={(event) => setHoldLabel(event.target.value)}
              placeholder="Contoh: Mas Budi / Antrian depan"
              maxLength={60}
              autoFocus
            />
          </Field>
          <Field label="Catatan (opsional)" htmlFor="hold-tx-note">
            <Textarea
              id="hold-tx-note"
              value={holdNote}
              onChange={(event) => setHoldNote(event.target.value)}
              placeholder="Contoh: ambil dompet dulu, tambah es..."
              rows={2}
              maxLength={160}
            />
          </Field>
          <div className="flex gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              onClick={() => setHoldModalOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" className="flex-1">
              <PauseCircle className="size-4" />
              Simpan & tunda
            </Button>
          </div>
        </form>
      </Modal>

      {/* Held transactions list modal */}
      <Modal
        open={heldListOpen}
        onClose={() => {
          setPendingResumeId(null);
          setHeldListOpen(false);
        }}
        title="Transaksi ditunda"
        description={
          heldTransactions.length > 0
            ? `${heldTransactions.length} pesanan menunggu dilanjutkan`
            : "Belum ada pesanan yang ditunda"
        }
        size="md"
      >
        {heldTransactions.length > 0 ? (
          <div className="space-y-3">
            {heldTransactions.map((held) => {
              const summary = heldTransactionSummary(held);
              const askingConflict = pendingResumeId === held.id;
              return (
                <div
                  key={held.id}
                  className="rounded-2xl border border-line bg-white p-3.5 shadow-[0_2px_8px_-6px_rgba(58,38,22,0.12)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate font-display text-sm font-bold text-ink">
                          {held.label}
                        </p>
                        <Badge tone="warning">
                          {formatTime(held.createdAt)}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {held.items
                          .map((item) => `${item.quantity}× ${item.productName}`)
                          .join(", ")}
                      </p>
                      {held.note ? (
                        <p className="mt-1 text-xs italic text-[#8a6107]">
                          “{held.note}”
                        </p>
                      ) : null}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-display text-sm font-extrabold text-ink">
                        {formatRupiah(summary.total)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {summary.itemCount} item
                      </p>
                    </div>
                  </div>

                  {askingConflict ? (
                    <div className="mt-3 rounded-xl border border-[#f0dca9] bg-sun-soft p-3">
                      <p className="text-xs font-semibold text-[#81631b]">
                        Keranjang aktif masih berisi {itemCount} item. Pilih
                        tindakan:
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          onClick={() => resumeHeldTransaction(held, "swap")}
                        >
                          Tunda keranjang aktif & lanjutkan
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => resumeHeldTransaction(held, "replace")}
                        >
                          Timpa keranjang aktif
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setPendingResumeId(null)}
                        >
                          Batal
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center justify-end gap-2 border-t border-line/60 pt-2.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => deleteHeldTransaction(held)}
                        className="text-muted-foreground hover:bg-berry-soft hover:text-berry"
                      >
                        <Trash2 className="size-3.5" />
                        Hapus
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => handleResumeClick(held)}
                      >
                        <Play className="size-3.5" />
                        Lanjutkan
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={<Clock className="size-5" />}
            title="Tidak ada transaksi ditunda"
            description="Saat pembeli masih memilih atau belum siap bayar, tekan tombol Tunda di keranjang pesanan."
          />
        )}
      </Modal>

      {/* Close shift confirmation */}
      <Modal
        open={closeConfirmOpen}
        onClose={() => setCloseConfirmOpen(false)}
        title="Tutup shift sekarang?"
        description="Hitung uang kas fisik sebelum menutup shift."
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setCloseConfirmOpen(false)}
            >
              Lanjut jualan
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => router.push("/shift/close")}
            >
              Tutup shift
              <ChevronLeft className="size-4 rotate-180" />
            </Button>
          </div>
        }
      >
        <div className="flex items-start gap-3 rounded-2xl bg-[#fff8ef] p-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-brand shadow-sm">
            <Wallet className="size-5" />
          </span>
          <div>
            <p className="text-sm font-bold text-ink">
              Ringkasan akan otomatis dihitung
            </p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Sistem akan menghitung omzet, jumlah transaksi, dan kas
              seharusnya. Kamu tinggal memasukkan uang fisik yang ada di
              gerobak.
            </p>
          </div>
        </div>
        {isShared ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#f0dca9] bg-sun-soft px-3 py-2.5 text-sm text-[#81631b]">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
            Shift ini dijaga {memberNames}. Pastikan semua berhenti jualan dan
            tidak ada pesanan tertunda di HP masing-masing. Selisih kas
            ditanggung bersama.
          </div>
        ) : null}
        {itemCount > 0 ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#f0dca9] bg-sun-soft px-3 py-2.5 text-sm text-[#81631b]">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
            Masih ada {itemCount} item di keranjang yang belum dibayar. Item ini
            tidak akan tercatat.
          </div>
        ) : null}
        {heldTransactions.length > 0 ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#f0dca9] bg-sun-soft px-3 py-2.5 text-sm text-[#81631b]">
            <Clock className="mt-0.5 size-3.5 shrink-0" />
            Masih ada {heldTransactions.length} transaksi ditunda yang belum
            dibayar. Pesanan ditunda tidak akan tercatat sebagai penjualan.
          </div>
        ) : null}
        <div className="mt-3 flex items-center justify-between rounded-xl border border-line px-3 py-2.5 text-sm">
          <span className="text-muted-foreground">Omzet sementara</span>
          <span className="font-bold text-ink">
            {formatRupiah(totals.totalSales)}
          </span>
        </div>
      </Modal>
    </div>
  );
}

function MobileStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="shrink-0">
      <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {label}
      </p>
      <p className="mt-0.5 text-sm font-bold whitespace-nowrap text-ink">
        {value}
      </p>
    </div>
  );
}

function CartLine({
  line,
  onChange,
  mobile,
}: {
  line: StockItem & { quantity: number };
  onChange: (delta: number) => void;
  mobile?: boolean;
}) {
  return (
    <div className="flex gap-2.5 py-3">
      <div className="min-w-0 flex-1">
        <p className="line-clamp-1 text-sm font-bold text-ink">
          {line.productName}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {formatRupiah(line.unitPrice)} · sisa {line.remaining}
        </p>
        <div className="mt-1.5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChange(-1)}
            className="grid size-10 place-items-center rounded-lg border border-line bg-white text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink"
            aria-label={`Kurangi ${line.productName}`}
          >
            <Minus className="size-4" />
          </button>
          <span className="min-w-6 text-center text-sm font-bold text-ink">
            {line.quantity}
          </span>
          <button
            type="button"
            onClick={() => onChange(1)}
            disabled={line.quantity >= line.remaining}
            className="grid size-10 place-items-center rounded-lg border border-line bg-white text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink disabled:opacity-40"
            aria-label={`Tambah ${line.productName}`}
          >
            <Plus className="size-4" />
          </button>
          {mobile ? (
            <button
              type="button"
              onClick={() => onChange(-line.quantity)}
              className="ml-1 grid size-10 place-items-center rounded-lg text-muted-foreground transition hover:bg-berry-soft hover:text-berry"
              aria-label={`Hapus ${line.productName}`}
            >
              <Trash2 className="size-4" />
            </button>
          ) : null}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-sm font-bold text-ink">
          {formatRupiah(line.quantity * line.unitPrice)}
        </p>
      </div>
    </div>
  );
}
