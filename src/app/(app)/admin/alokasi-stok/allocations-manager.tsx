"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  Check,
  CircleAlert,
  ClipboardCheck,
  Copy,
  Inbox,
  PackageCheck,
  Plus,
  Send,
  Store,
  Truck,
  UserRound,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { MaterialQtyEditor } from "@/components/material-qty-editor";
import { ProductQtyEditor, QtyStepper } from "@/components/product-qty-editor";
import { filterProductsForBusinessUnit } from "@/lib/business-units";
import { apiRequest } from "@/lib/client-api";
import {
  cn,
  formatDate,
  formatNumber,
  formatTime,
} from "@/lib/format";
import { formatOutletQty, outletUnit } from "@/lib/inventory";
import type {
  AllocationAdminRow,
  AllocationDetail,
  AllocationStatus,
  PreviousAllocation,
} from "@/queries/allocations";
import type { OutletMaterial } from "@/queries/outlet-requests";
import type {
  OpenShiftRestockOption,
  PendingRestockRequestRow,
} from "@/queries/restock";

type BranchOption = {
  id: string;
  name: string;
  address?: string | null;
  businessUnitId: string;
  businessUnitName: string;
};
type StaffOption = { id: string; name: string };
type ProductOption = {
  id: string;
  name: string;
  category: string;
  sellPrice: number;
  businessUnitId: string | null;
  businessUnitName?: string | null;
};

/** Ringkasan stok dapur per produk untuk badge & peringatan non-blocking (P06). */
export type KitchenStockMap = Record<
  string,
  { qtyRemaining: number; oldestBatchDate: string }
>;

type Filters = {
  date: string;
  status: "" | AllocationStatus;
  branchId: string;
  staffId: string;
};

type AllocationsManagerProps = {
  initialAllocations: AllocationAdminRow[];
  initialRestockRequests: PendingRestockRequestRow[];
  openShifts: OpenShiftRestockOption[];
  today: string;
  branches: BranchOption[];
  staff: StaffOption[];
  products: ProductOption[];
  materials: OutletMaterial[];
  kitchenStockMap: KitchenStockMap;
};

const STATUS_OPTIONS: { value: "" | AllocationStatus; label: string }[] = [
  { value: "", label: "Semua status" },
  { value: "PENDING", label: "Menunggu diterima" },
  { value: "DISCREPANCY", label: "Selisih terima" },
  { value: "RECEIVED", label: "Diterima" },
  { value: "RESOLVED", label: "Selesai" },
  { value: "CANCELLED", label: "Dibatalkan" },
];

const STATUS_META: Record<
  AllocationStatus,
  {
    label: string;
    tone: "neutral" | "brand" | "success" | "warning" | "danger";
  }
> = {
  PENDING: { label: "Menunggu diterima", tone: "warning" },
  RECEIVED: { label: "Diterima", tone: "success" },
  DISCREPANCY: { label: "Selisih terima", tone: "danger" },
  RESOLVED: { label: "Selesai", tone: "brand" },
  CANCELLED: { label: "Dibatalkan", tone: "neutral" },
};

function allocationDateLabel(date: string) {
  return formatDate(`${date}T12:00:00+07:00`, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function StatusBadge({ status }: { status: AllocationStatus }) {
  const meta = STATUS_META[status];
  return (
    <Badge tone={meta.tone} className="px-2 py-0.5 text-xs">
      {meta.label}
    </Badge>
  );
}

/** Badge kode batch dapur asal barang (jejak FIFO, P06). */
function ProductionBatchBadges({ codes }: { codes?: string[] | null }) {
  if (!codes || codes.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {codes.map((code) => (
        <Badge
          key={code}
          tone="outline"
          className="px-1.5 py-0.5 text-[10px] font-mono"
        >
          {code}
        </Badge>
      ))}
    </div>
  );
}

function Destination({ row }: { row: AllocationAdminRow }) {
  const pintuDua = !row.branchId || !row.staffId;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        {row.branchId ? (
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-ink">
            <Store className="size-3.5 text-brand" />
            {row.branchName}
          </span>
        ) : (
          <Badge tone="outline" className="px-1.5 py-0.5 text-xs">
            Cabang belum ditentukan
          </Badge>
        )}
        {row.staffId ? (
          <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
            <UserRound className="size-3.5" />
            {row.staffName}
          </span>
        ) : (
          <Badge tone="outline" className="px-1.5 py-0.5 text-xs">
            Staff belum ditentukan
          </Badge>
        )}
        {pintuDua ? (
          <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
            Pintu 2
          </Badge>
        ) : null}
      </div>
      {row.note ? (
        <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
          {row.note}
        </p>
      ) : null}
    </div>
  );
}

export function AllocationsManager({
  initialAllocations,
  initialRestockRequests,
  openShifts,
  today,
  branches,
  staff,
  products,
  materials,
  kitchenStockMap,
}: AllocationsManagerProps) {
  const router = useRouter();
  const [filters, setFilters] = useState<Filters>({
    date: today,
    status: "",
    branchId: "",
    staffId: "",
  });
  const [allocations, setAllocations] = useState(initialAllocations);
  const [restockRequests, setRestockRequests] = useState(
    initialRestockRequests,
  );
  const [loading, setLoading] = useState(false);
  const loadSeq = useRef(0);

  const load = useCallback(async (nextFilters: Filters) => {
    const seq = ++loadSeq.current;
    setLoading(true);
    const params = new URLSearchParams();
    if (nextFilters.date) params.set("date", nextFilters.date);
    if (nextFilters.status) params.set("status", nextFilters.status);
    if (nextFilters.branchId) params.set("branchId", nextFilters.branchId);
    if (nextFilters.staffId) params.set("staffId", nextFilters.staffId);

    const result = await apiRequest<{ allocations: AllocationAdminRow[] }>(
      `/api/admin/allocations?${params.toString()}`,
    );
    if (seq !== loadSeq.current) return;
    setLoading(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setAllocations(result.data.allocations);
  }, []);

  const updateFilters = useCallback(
    (patch: Partial<Filters>) => {
      const next = { ...filters, ...patch };
      setFilters(next);
      void load(next);
    },
    [filters, load],
  );

  const refresh = useCallback(() => {
    void load(filters);
    router.refresh();
  }, [filters, load, router]);

  const summary = useMemo(
    () => ({
      total: allocations.length,
      pending: allocations.filter((row) => row.status === "PENDING").length,
      discrepancy: allocations.filter((row) => row.status === "DISCREPANCY")
        .length,
      restockRequests: restockRequests.length,
    }),
    [allocations, restockRequests],
  );

  // ── Buat alokasi ────────────────────────────────────────────────────────
  const [createOpen, setCreateOpen] = useState(false);
  const [createBranchId, setCreateBranchId] = useState("");
  const [createStaffId, setCreateStaffId] = useState("");
  const [createDate, setCreateDate] = useState(today);
  const [createNote, setCreateNote] = useState("");
  const [createQty, setCreateQty] = useState<Record<string, number>>({});
  const [createError, setCreateError] = useState<string | null>(null);
  const [createFields, setCreateFields] = useState<Record<string, string>>({});
  const [createSaving, setCreateSaving] = useState(false);
  const [copying, setCopying] = useState(false);

  function openCreate() {
    setCreateBranchId("");
    setCreateStaffId("");
    setCreateDate(today);
    setCreateNote("");
    setCreateQty({});
    setCreateError(null);
    setCreateFields({});
    setCreateOpen(true);
  }

  const createItems = useMemo(
    () =>
      Object.entries(createQty)
        .filter(([, qty]) => qty > 0)
        .map(([productId, allocatedQty]) => ({ productId, allocatedQty })),
    [createQty],
  );

  const createTotalPcs = createItems.reduce(
    (sum, item) => sum + item.allocatedQty,
    0,
  );

  const createBranch =
    branches.find((branch) => branch.id === createBranchId) ?? null;
  const createProducts = useMemo(
    () =>
      filterProductsForBusinessUnit(
        products,
        createBranch?.businessUnitId ?? null,
      ),
    [products, createBranch?.businessUnitId],
  );

  /** Ganti cabang & bersihkan produk yang tidak cocok dengan unit usaha baru. */
  function changeCreateBranch(nextBranchId: string) {
    setCreateBranchId(nextBranchId);
    const nextBranch = branches.find((branch) => branch.id === nextBranchId);
    if (!nextBranch) return;

    const allowedIds = new Set(
      filterProductsForBusinessUnit(products, nextBranch.businessUnitId).map(
        (product) => product.id,
      ),
    );
    setCreateQty((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([productId]) =>
          allowedIds.has(productId),
        ),
      ),
    );
  }

  async function copyYesterday() {
    if (!createBranchId && !createStaffId) {
      toast.error("Pilih cabang atau staff dulu agar qty yang disalin relevan.");
      return;
    }
    setCopying(true);
    const params = new URLSearchParams({ date: createDate });
    if (createBranchId) params.set("branchId", createBranchId);
    if (createStaffId) params.set("staffId", createStaffId);

    const result = await apiRequest<{ allocation: PreviousAllocation | null }>(
      `/api/admin/allocations/previous?${params.toString()}`,
    );
    setCopying(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    if (!result.data.allocation) {
      toast.info("Belum ada alokasi sebelumnya untuk tujuan ini.");
      return;
    }

    const activeIds = new Set(createProducts.map((product) => product.id));
    const nextQty: Record<string, number> = {};
    for (const item of result.data.allocation.items) {
      if (activeIds.has(item.productId)) {
        nextQty[item.productId] = item.allocatedQty;
      }
    }
    setCreateQty(nextQty);
    toast.success(
      `Qty disalin dari alokasi ${allocationDateLabel(result.data.allocation.allocationDate)}.`,
    );
  }

  async function submitCreate(event: React.FormEvent) {
    event.preventDefault();
    setCreateError(null);
    setCreateFields({});

    if (!createBranchId && !createStaffId) {
      setCreateError("Isi minimal cabang atau staff untuk alokasi ini.");
      return;
    }
    if (createItems.length === 0) {
      setCreateError("Tambahkan minimal satu produk dengan jumlah di atas 0.");
      return;
    }

    setCreateSaving(true);
    const result = await apiRequest<{ allocation: { id: string } }>(
      "/api/admin/allocations",
      {
        method: "POST",
        json: {
          allocationDate: createDate,
          branchId: createBranchId || null,
          staffId: createStaffId || null,
          note: createNote.trim() || null,
          items: createItems,
        },
      },
    );
    setCreateSaving(false);

    if (!result.ok) {
      setCreateError(result.error);
      setCreateFields(result.fields ?? {});
      return;
    }

    toast.success("Paket alokasi stok dibuat.");
    setCreateOpen(false);
    refresh();
  }

  // ── Override alokasi PENDING ────────────────────────────────────────────
  const [overrideId, setOverrideId] = useState<string | null>(null);
  const [overrideDetail, setOverrideDetail] =
    useState<AllocationDetail | null>(null);
  const [overrideLoading, setOverrideLoading] = useState(false);
  const [overrideBranchId, setOverrideBranchId] = useState("");
  const [overrideStaffId, setOverrideStaffId] = useState("");
  const [overrideNote, setOverrideNote] = useState("");
  const [overrideQty, setOverrideQty] = useState<Record<string, number>>({});
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [overrideSaving, setOverrideSaving] = useState(false);

  const fetchDetail = useCallback(async (id: string) => {
    const result = await apiRequest<{ allocation: AllocationDetail }>(
      `/api/admin/allocations/${id}`,
    );
    if (!result.ok) {
      toast.error(result.error);
      return null;
    }
    return result.data.allocation;
  }, []);

  async function openOverride(row: AllocationAdminRow) {
    setOverrideId(row.id);
    setOverrideDetail(null);
    setOverrideError(null);
    setOverrideLoading(true);

    const detail = await fetchDetail(row.id);
    setOverrideLoading(false);
    if (!detail) return;
    setOverrideDetail(detail);
    setOverrideBranchId(detail.branchId ?? "");
    setOverrideStaffId(detail.staffId ?? "");
    setOverrideNote(detail.note ?? "");
    const qty: Record<string, number> = {};
    for (const item of detail.items) qty[item.productId] = item.allocatedQty;
    setOverrideQty(qty);
  }

  const overrideBranch =
    branches.find((branch) => branch.id === overrideBranchId) ?? null;
  const overrideProducts = useMemo(() => {
    const base = filterProductsForBusinessUnit(
      products,
      overrideBranch?.businessUnitId ?? null,
    );
    if (!overrideDetail) return base;
    const known = new Set(base.map((product) => product.id));
    const extras = overrideDetail.items
      .filter((item) => !known.has(item.productId))
      .map((item) => ({
        id: item.productId,
        name: item.productName,
        category: item.category ?? "Lainnya",
        sellPrice: item.unitPrice,
        businessUnitId: item.businessUnitId,
        businessUnitName: item.businessUnitName,
      }));
    return [
      ...base,
      ...filterProductsForBusinessUnit(
        extras,
        overrideBranch?.businessUnitId ?? null,
      ),
    ];
  }, [overrideBranch?.businessUnitId, overrideDetail, products]);

  /** Ganti cabang override & bersihkan qty produk yang tidak kompatibel. */
  function changeOverrideBranch(nextBranchId: string) {
    setOverrideBranchId(nextBranchId);
    const nextBranch = branches.find((branch) => branch.id === nextBranchId);
    if (!nextBranch) return;

    const allowedIds = new Set(
      filterProductsForBusinessUnit(products, nextBranch.businessUnitId).map(
        (product) => product.id,
      ),
    );
    for (const item of overrideDetail?.items ?? []) {
      if (
        item.businessUnitId === null ||
        item.businessUnitId === nextBranch.businessUnitId
      ) {
        allowedIds.add(item.productId);
      }
    }
    setOverrideQty((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([productId]) =>
          allowedIds.has(productId),
        ),
      ),
    );
  }

  async function submitOverride(event: React.FormEvent) {
    event.preventDefault();
    if (!overrideId) return;
    setOverrideError(null);

    if (!overrideBranchId && !overrideStaffId) {
      setOverrideError("Isi minimal cabang atau staff untuk alokasi ini.");
      return;
    }
    const items = Object.entries(overrideQty)
      .filter(([, qty]) => qty > 0)
      .map(([productId, allocatedQty]) => ({ productId, allocatedQty }));
    if (items.length === 0) {
      setOverrideError("Sisakan minimal satu produk dengan jumlah di atas 0.");
      return;
    }

    setOverrideSaving(true);
    const result = await apiRequest<{ allocation: { id: string } }>(
      `/api/admin/allocations/${overrideId}`,
      {
        method: "PATCH",
        json: {
          branchId: overrideBranchId || null,
          staffId: overrideStaffId || null,
          note: overrideNote.trim() || null,
          items,
        },
      },
    );
    setOverrideSaving(false);

    if (!result.ok) {
      setOverrideError(result.error);
      return;
    }

    toast.success("Alokasi stok diperbarui.");
    setOverrideId(null);
    setOverrideDetail(null);
    refresh();
  }

  // ── Batalkan alokasi PENDING ────────────────────────────────────────────
  const [cancelTarget, setCancelTarget] = useState<AllocationAdminRow | null>(
    null,
  );
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSaving, setCancelSaving] = useState(false);

  function openCancel(row: AllocationAdminRow) {
    setCancelTarget(row);
    setCancelReason("");
    setCancelError(null);
  }

  async function submitCancel(event: React.FormEvent) {
    event.preventDefault();
    if (!cancelTarget) return;
    setCancelError(null);
    if (cancelReason.trim().length < 10) {
      setCancelError("Alasan pembatalan minimal 10 karakter.");
      return;
    }

    setCancelSaving(true);
    const result = await apiRequest<{ allocation: { id: string } }>(
      `/api/admin/allocations/${cancelTarget.id}/cancel`,
      { method: "POST", json: { reason: cancelReason.trim() } },
    );
    setCancelSaving(false);

    if (!result.ok) {
      if (
        result.status === 409 &&
        (!result.fields || Object.keys(result.fields).length === 0)
      ) {
        toast.error(result.error);
        setCancelTarget(null);
        router.refresh();
        return;
      }
      setCancelError(result.error);
      return;
    }

    toast.success("Alokasi stok dibatalkan.");
    setCancelTarget(null);
    refresh();
  }

  // ── Kirim restock (dari request atau langsung) ─────────────────────────
  const [sendOpen, setSendOpen] = useState(false);
  const [sendShiftId, setSendShiftId] = useState("");
  const [sendRequestId, setSendRequestId] = useState<string | null>(null);
  const [sendNote, setSendNote] = useState("");
  const [sendQty, setSendQty] = useState<Record<string, number>>({});
  const [sendMaterialQty, setSendMaterialQty] = useState<
    Record<string, number>
  >({});
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendSaving, setSendSaving] = useState(false);

  function openDirectSend() {
    if (openShifts.length === 0) {
      toast.info("Belum ada shift yang sedang berjalan.");
      return;
    }
    setSendShiftId("");
    setSendRequestId(null);
    setSendNote("");
    setSendQty({});
    setSendMaterialQty({});
    setSendError(null);
    setSendOpen(true);
  }

  function openSendFromRequest(row: PendingRestockRequestRow) {
    const activeIds = new Set(
      filterProductsForBusinessUnit(products, row.businessUnitId).map(
        (product) => product.id,
      ),
    );
    const qty: Record<string, number> = {};
    for (const item of row.items) {
      if (activeIds.has(item.productId)) {
        qty[item.productId] = item.requestedQty;
      }
    }
    const activeMaterialIds = new Set(
      filterProductsForBusinessUnit(materials, row.businessUnitId).map(
        (material) => material.id,
      ),
    );
    const materialQty: Record<string, number> = {};
    for (const material of row.materials) {
      if (!activeMaterialIds.has(material.rawMaterialId)) continue;
      const unit = outletUnit(material);
      materialQty[material.rawMaterialId] = Math.max(
        1,
        Math.floor(material.requestedQty / unit.factor),
      );
    }
    setSendShiftId(row.shiftId);
    setSendRequestId(row.id);
    setSendNote("");
    setSendQty(qty);
    setSendMaterialQty(materialQty);
    setSendError(null);
    setSendOpen(true);
  }

  const sendShift =
    openShifts.find((shift) => shift.id === sendShiftId) ?? null;
  const sendProducts = useMemo(
    () =>
      filterProductsForBusinessUnit(
        products,
        sendShift?.businessUnitId ?? null,
      ),
    [products, sendShift?.businessUnitId],
  );
  const sendMaterials = useMemo(
    () =>
      filterProductsForBusinessUnit(
        materials,
        sendShift?.businessUnitId ?? null,
      ),
    [materials, sendShift?.businessUnitId],
  );

  /** Ganti shift tujuan & bersihkan produk yang tidak cocok unit usahanya. */
  function changeSendShift(nextShiftId: string) {
    setSendShiftId(nextShiftId);
    const nextShift = openShifts.find((shift) => shift.id === nextShiftId);
    if (!nextShift) return;

    const allowedIds = new Set(
      filterProductsForBusinessUnit(products, nextShift.businessUnitId).map(
        (product) => product.id,
      ),
    );
    setSendQty((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([productId]) =>
          allowedIds.has(productId),
        ),
      ),
    );
    const allowedMaterialIds = new Set(
      filterProductsForBusinessUnit(materials, nextShift.businessUnitId).map(
        (material) => material.id,
      ),
    );
    setSendMaterialQty((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([rawMaterialId]) =>
          allowedMaterialIds.has(rawMaterialId),
        ),
      ),
    );
  }

  const sendItems = useMemo(
    () =>
      Object.entries(sendQty)
        .filter(([, qty]) => qty > 0)
        .map(([productId, allocatedQty]) => ({ productId, allocatedQty })),
    [sendQty],
  );
  const sendTotalPcs = sendItems.reduce(
    (sum, item) => sum + item.allocatedQty,
    0,
  );
  const sendMaterialItems = useMemo(
    () =>
      sendMaterials.flatMap((material) => {
        const displayQty = sendMaterialQty[material.id] ?? 0;
        if (displayQty <= 0) return [];
        return [
          {
            rawMaterialId: material.id,
            allocatedQty: displayQty * outletUnit(material).factor,
          },
        ];
      }),
    [sendMaterials, sendMaterialQty],
  );
  const sendMaterialCount = sendMaterialItems.length;

  async function submitSend(event: React.FormEvent) {
    event.preventDefault();
    setSendError(null);
    if (!sendShiftId) {
      setSendError("Pilih shift yang sedang berjalan.");
      return;
    }
    if (sendItems.length === 0 && sendMaterialItems.length === 0) {
      setSendError(
        "Tambahkan minimal satu produk atau barang pendukung dengan jumlah di atas 0.",
      );
      return;
    }

    setSendSaving(true);
    const result = await apiRequest<{ allocation: { id: string } }>(
      `/api/admin/shifts/${sendShiftId}/restock`,
      {
        method: "POST",
        json: {
          items: sendItems,
          materials: sendMaterialItems,
          note: sendNote.trim() || undefined,
          requestId: sendRequestId ?? undefined,
        },
      },
    );
    setSendSaving(false);

    if (!result.ok) {
      if (
        result.status === 409 &&
        (!result.fields || Object.keys(result.fields).length === 0)
      ) {
        toast.error(result.error);
        setSendOpen(false);
        router.refresh();
        return;
      }
      setSendError(result.error);
      return;
    }

    if (sendRequestId) {
      setRestockRequests((current) =>
        current.filter((row) => row.id !== sendRequestId),
      );
    }
    toast.success("Restock berhasil dikirim ke shift.");
    setSendOpen(false);
    refresh();
  }

  // ── Tolak request restock ──────────────────────────────────────────────
  const [rejectTarget, setRejectTarget] =
    useState<PendingRestockRequestRow | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [rejectSaving, setRejectSaving] = useState(false);

  function openReject(row: PendingRestockRequestRow) {
    setRejectTarget(row);
    setRejectReason("");
    setRejectError(null);
  }

  async function submitReject(event: React.FormEvent) {
    event.preventDefault();
    if (!rejectTarget) return;
    setRejectError(null);
    if (rejectReason.trim().length < 10) {
      setRejectError("Alasan penolakan minimal 10 karakter.");
      return;
    }

    setRejectSaving(true);
    const result = await apiRequest<{ restockRequest: { id: string } }>(
      `/api/admin/restock-requests/${rejectTarget.id}/reject`,
      { method: "POST", json: { reason: rejectReason.trim() } },
    );
    setRejectSaving(false);

    if (!result.ok) {
      if (
        result.status === 409 &&
        (!result.fields || Object.keys(result.fields).length === 0)
      ) {
        toast.error(result.error);
        setRejectTarget(null);
        router.refresh();
        return;
      }
      setRejectError(result.error);
      return;
    }

    setRestockRequests((current) =>
      current.filter((row) => row.id !== rejectTarget.id),
    );
    toast.success("Request restock ditolak.");
    setRejectTarget(null);
    refresh();
  }

  // ── Review selisih terima ───────────────────────────────────────────────
  const [resolveId, setResolveId] = useState<string | null>(null);
  const [resolveDetail, setResolveDetail] =
    useState<AllocationDetail | null>(null);
  const [resolveLoading, setResolveLoading] = useState(false);
  const [resolveNote, setResolveNote] = useState("");
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [resolveSaving, setResolveSaving] = useState<
    "APPROVE_STAFF" | "KEEP_ADMIN" | null
  >(null);

  async function openResolve(row: AllocationAdminRow) {
    setResolveId(row.id);
    setResolveDetail(null);
    setResolveNote("");
    setResolveError(null);
    setResolveLoading(true);
    const detail = await fetchDetail(row.id);
    setResolveLoading(false);
    if (!detail) return;
    setResolveDetail(detail);
  }

  async function submitResolve(decision: "APPROVE_STAFF" | "KEEP_ADMIN") {
    if (!resolveId) return;
    setResolveError(null);
    setResolveSaving(decision);
    const result = await apiRequest<{ allocation: { id: string } }>(
      `/api/admin/allocations/${resolveId}/resolve`,
      {
        method: "POST",
        json: {
          decision,
          note: resolveNote.trim() || undefined,
        },
      },
    );
    setResolveSaving(null);

    if (!result.ok) {
      if (
        result.status === 409 &&
        (!result.fields || Object.keys(result.fields).length === 0)
      ) {
        toast.error(result.error);
        setResolveId(null);
        setResolveDetail(null);
        router.refresh();
        return;
      }
      setResolveError(result.error);
      return;
    }

    toast.success(
      decision === "APPROVE_STAFF"
        ? "Angka staf disetujui. Stok shift sudah disesuaikan."
        : "Angka admin dipertahankan. Stok shift tidak berubah.",
    );
    setResolveId(null);
    setResolveDetail(null);
    refresh();
  }

  // ── Koreksi alokasi yang sudah diterima ────────────────────────────────
  const [correctId, setCorrectId] = useState<string | null>(null);
  const [correctDetail, setCorrectDetail] =
    useState<AllocationDetail | null>(null);
  const [correctLoading, setCorrectLoading] = useState(false);
  const [correctQty, setCorrectQty] = useState<Record<string, number>>({});
  const [correctReason, setCorrectReason] = useState("");
  const [correctError, setCorrectError] = useState<string | null>(null);
  const [correctSaving, setCorrectSaving] = useState(false);

  async function openCorrect(row: AllocationAdminRow) {
    setCorrectId(row.id);
    setCorrectDetail(null);
    setCorrectQty({});
    setCorrectReason("");
    setCorrectError(null);
    setCorrectLoading(true);

    const detail = await fetchDetail(row.id);
    setCorrectLoading(false);
    if (!detail) return;
    setCorrectDetail(detail);
    const qty: Record<string, number> = {};
    for (const item of detail.items) {
      qty[item.productId] = item.approvedQty ?? item.allocatedQty;
    }
    setCorrectQty(qty);
  }

  const correctExistingIds = useMemo(
    () => new Set((correctDetail?.items ?? []).map((item) => item.productId)),
    [correctDetail],
  );

  const correctAdditionalProducts = useMemo(() => {
    if (!correctDetail) return [];
    return filterProductsForBusinessUnit(
      products,
      correctDetail.branchBusinessUnitId,
    ).filter((product) => !correctExistingIds.has(product.id));
  }, [correctDetail, correctExistingIds, products]);

  const correctChanges = useMemo(() => {
    if (!correctDetail) return [];
    const changes: {
      productId: string;
      productName: string;
      fromQty: number;
      toQty: number;
      kind: "plus" | "minus" | "zero" | "new";
    }[] = [];

    for (const item of correctDetail.items) {
      const fromQty = item.approvedQty ?? item.allocatedQty;
      const toQty = correctQty[item.productId] ?? fromQty;
      if (toQty !== fromQty) {
        changes.push({
          productId: item.productId,
          productName: item.productName,
          fromQty,
          toQty,
          kind: toQty === 0 ? "zero" : toQty > fromQty ? "plus" : "minus",
        });
      }
    }

    for (const product of correctAdditionalProducts) {
      const toQty = correctQty[product.id] ?? 0;
      if (toQty > 0) {
        changes.push({
          productId: product.id,
          productName: product.name,
          fromQty: 0,
          toQty,
          kind: "new",
        });
      }
    }

    return changes;
  }, [correctAdditionalProducts, correctDetail, correctQty]);

  const hasCorrectChanges = correctChanges.length > 0;

  async function submitCorrect(event: React.FormEvent) {
    event.preventDefault();
    if (!correctId || !correctDetail) return;
    setCorrectError(null);

    if (!hasCorrectChanges) {
      setCorrectError("Belum ada perubahan jumlah produk yang dilakukan.");
      return;
    }
    if (correctReason.trim().length < 10) {
      setCorrectError("Alasan koreksi minimal 10 karakter.");
      return;
    }

    const items = [
      ...correctDetail.items.map((item) => ({
        productId: item.productId,
        qty:
          correctQty[item.productId] ?? (item.approvedQty ?? item.allocatedQty),
      })),
      ...correctAdditionalProducts
        .map((product) => ({
          productId: product.id,
          qty: correctQty[product.id] ?? 0,
        }))
        .filter((item) => item.qty > 0),
    ];

    setCorrectSaving(true);
    const result = await apiRequest<{ allocation: { id: string } }>(
      `/api/admin/allocations/${correctId}/correct`,
      {
        method: "POST",
        json: {
          reason: correctReason.trim(),
          items,
        },
      },
    );
    setCorrectSaving(false);

    if (!result.ok) {
      setCorrectError(result.error);
      return;
    }

    toast.success("Koreksi alokasi stok disimpan.");
    setCorrectId(null);
    setCorrectDetail(null);
    await load(filters);
    router.refresh();
  }

  const filterActive =
    filters.date !== today || Boolean(filters.status) ||
    Boolean(filters.branchId) || Boolean(filters.staffId);

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Gudang"
        title="Alokasi stok harian"
        description="Siapkan paket stok untuk staff sebelum shift dibuka. Isi cabang dan/atau staff, lalu bagikan qty produk untuk hari ini."
        actions={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <Button
              variant="secondary"
              onClick={openDirectSend}
              className="min-h-11 w-full text-sm sm:min-h-9 sm:w-auto"
            >
              <Truck className="size-4" />
              Kirim restock
            </Button>
            <Button
              onClick={openCreate}
              className="min-h-11 w-full text-sm sm:min-h-9 sm:w-auto"
            >
              <Plus className="size-4" />
              Buat alokasi
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <div className="card-flat flex items-center gap-2.5 p-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#f8f1e8] text-[#8d7662]">
            <PackageCheck className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">
              Paket
            </p>
            <p className="font-display text-lg leading-tight font-bold text-ink">
              {summary.total}
            </p>
          </div>
        </div>
        <div className="card-flat flex items-center gap-2.5 p-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sun-soft text-[#a77505]">
            <ClipboardCheck className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">
              Menunggu
            </p>
            <p className="font-display text-lg leading-tight font-bold text-ink">
              {summary.pending}
            </p>
          </div>
        </div>
        <div className="card-flat flex items-center gap-2.5 p-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-berry-soft text-berry">
            <CircleAlert className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">
              Selisih
            </p>
            <p className="font-display text-lg leading-tight font-bold text-ink">
              {summary.discrepancy}
            </p>
          </div>
        </div>
        <div className="card-flat flex items-center gap-2.5 p-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-dark">
            <Inbox className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">
              Request
            </p>
            <p className="font-display text-lg leading-tight font-bold text-ink">
              {summary.restockRequests}
            </p>
          </div>
        </div>
      </div>

      {restockRequests.length > 0 ? (
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-line/80 px-4 py-3.5 sm:px-5">
            <div className="flex items-center gap-2">
              <Inbox className="size-4 text-brand" />
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Request restock menunggu
                </h2>
                <p className="text-xs text-muted-foreground">
                  Staff meminta tambahan stok untuk shift yang sedang berjalan.
                </p>
              </div>
            </div>
            <Badge tone="warning" className="shrink-0">
              {restockRequests.length}
            </Badge>
          </div>
          <div className="divide-y divide-line/70">
            {restockRequests.map((row) => (
              <div key={row.id} className="px-4 py-3.5 sm:px-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-ink">
                      {row.staffName} · {row.branchName}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Diminta {formatTime(row.createdAt)} · shift buka{" "}
                      {formatTime(row.shiftOpenedAt)}
                    </p>
                    {row.note ? (
                      <p className="mt-1 rounded-lg bg-[#fff8ef] px-2.5 py-1.5 text-xs leading-relaxed text-[#7d6552]">
                        “{row.note}”
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      onClick={() => openSendFromRequest(row)}
                      className="min-h-11 sm:min-h-8"
                    >
                      <Send className="size-3.5" />
                      Kirim restock
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => openReject(row)}
                      className="min-h-11 sm:min-h-8"
                    >
                      <XCircle className="size-3.5" />
                      Tolak
                    </Button>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {row.items.map((item) => (
                    <span
                      key={item.productId}
                      className="rounded-full border border-line bg-white px-2 py-0.5 text-xs font-semibold text-[#6f5b4c]"
                    >
                      {item.productName} ×{item.requestedQty}
                    </span>
                  ))}
                  {row.materials.map((material) => (
                    <span
                      key={material.rawMaterialId}
                      className="rounded-full border border-sun/30 bg-sun-soft px-2 py-0.5 text-xs font-semibold text-[#8a6107]"
                    >
                      {material.materialName} ·{" "}
                      {formatOutletQty(material.requestedQty, material)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="card p-3.5 sm:p-4">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Tanggal alokasi" htmlFor="filter-date">
            <Input
              id="filter-date"
              type="date"
              value={filters.date}
              onChange={(event) =>
                updateFilters({ date: event.target.value })
              }
            />
          </Field>
          <Field label="Status" htmlFor="filter-status">
            <Select
              id="filter-status"
              value={filters.status}
              onChange={(event) =>
                updateFilters({
                  status: event.target.value as Filters["status"],
                })
              }
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Cabang" htmlFor="filter-branch">
            <Select
              id="filter-branch"
              value={filters.branchId}
              onChange={(event) =>
                updateFilters({ branchId: event.target.value })
              }
            >
              <option value="">Semua cabang</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Staff" htmlFor="filter-staff">
            <Select
              id="filter-staff"
              value={filters.staffId}
              onChange={(event) =>
                updateFilters({ staffId: event.target.value })
              }
            >
              <option value="">Semua staff</option>
              {staff.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            Menampilkan {allocations.length} paket
            {loading ? " · memuat…" : ""}
          </p>
          {filterActive ? (
            <button
              type="button"
              onClick={() =>
                updateFilters({
                  date: today,
                  status: "",
                  branchId: "",
                  staffId: "",
                })
              }
              className="min-h-9 rounded-full px-3 text-xs font-semibold text-brand transition hover:bg-brand-soft"
            >
              Reset filter
            </button>
          ) : null}
        </div>
      </section>

      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold tracking-[-0.01em] text-ink">
          Daftar alokasi
        </h2>
        <span className="text-xs font-semibold text-muted-foreground">
          {allocations.length} paket
        </span>
      </div>

      {allocations.length > 0 ? (
        <>
          <section className="card overflow-hidden sm:hidden">
            <div className="divide-y divide-line/70">
              {allocations.map((row) => (
                <div key={row.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ink">
                        {allocationDateLabel(row.allocationDate)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {row.activeItemCount ?? row.itemCount} produk
                        {row.materialCount > 0
                          ? ` + ${row.materialCount} barang`
                          : ""}{" "}
                        ·{" "}
                        {formatNumber(
                          row.totalEffectiveQty ?? row.totalAllocatedQty,
                        )}{" "}
                        pcs
                        {row.totalEffectiveQty !== row.totalAllocatedQty ? (
                          <span className="ml-1 text-[11px] text-muted-foreground/80">
                            (awal {formatNumber(row.totalAllocatedQty)} pcs)
                          </span>
                        ) : null}
                      </p>
                      <ProductionBatchBadges
                        codes={row.productionBatchCodes}
                      />
                    </div>
                    <StatusBadge status={row.status} />
                  </div>
                  <div className="mt-2.5">
                    <Destination row={row} />
                  </div>
                  {row.discrepancyNote && row.status === "DISCREPANCY" ? (
                    <p className="mt-2 rounded-lg bg-berry-soft px-2.5 py-2 text-xs leading-relaxed text-berry">
                      Lapor staff: {row.discrepancyNote}
                    </p>
                  ) : null}
                  <AllocationActions
                    row={row}
                    onOverride={openOverride}
                    onCancel={openCancel}
                    onResolve={openResolve}
                    onCorrect={openCorrect}
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="card hidden overflow-hidden sm:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line/80 bg-[#fffaf3] text-xs font-bold tracking-wide text-muted-foreground uppercase">
                    <th className="px-4 py-3">Tanggal</th>
                    <th className="px-4 py-3">Tujuan</th>
                    <th className="px-4 py-3">Item</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Catatan</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {allocations.map((row) => (
                    <tr key={row.id} className="align-top hover:bg-[#fffaf3]">
                      <td className="px-4 py-3 whitespace-nowrap">
                        {allocationDateLabel(row.allocationDate)}
                      </td>
                      <td className="max-w-[260px] px-4 py-3">
                        <Destination row={row} />
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="font-semibold text-ink">
                          {row.activeItemCount ?? row.itemCount} produk
                          {row.materialCount > 0
                            ? ` + ${row.materialCount} barang`
                            : ""}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {formatNumber(
                            row.totalEffectiveQty ?? row.totalAllocatedQty,
                          )}{" "}
                          pcs
                          {row.totalEffectiveQty !== row.totalAllocatedQty ? (
                            <span className="ml-1 text-[11px] text-muted-foreground/80">
                              (awal {formatNumber(row.totalAllocatedQty)} pcs)
                            </span>
                          ) : null}
                        </span>
                        <ProductionBatchBadges
                          codes={row.productionBatchCodes}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={row.status} />
                      </td>
                      <td className="max-w-[240px] px-4 py-3">
                        {row.discrepancyNote && row.status === "DISCREPANCY" ? (
                          <p className="text-xs leading-relaxed text-berry">
                            {row.discrepancyNote}
                          </p>
                        ) : null}
                        {row.resolveNote ? (
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            {row.resolveNote}
                          </p>
                        ) : null}
                        {!row.discrepancyNote && !row.resolveNote ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <AllocationActions
                          row={row}
                          onOverride={openOverride}
                          onCancel={openCancel}
                          onResolve={openResolve}
                          onCorrect={openCorrect}
                          align="right"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <section className="card p-4 sm:p-5">
          <EmptyState
            icon={<PackageCheck className="size-5" />}
            title={loading ? "Memuat alokasi…" : "Belum ada alokasi stok"}
            description="Buat paket alokasi agar staff bisa menerima stok dari admin saat membuka shift."
            action={
              <Button
                onClick={openCreate}
                className="min-h-11 text-sm sm:min-h-9"
              >
                <Plus className="size-3.5" />
                Buat alokasi pertama
              </Button>
            }
          />
        </section>
      )}

      {/* Modal buat alokasi */}
      <Modal
        open={createOpen}
        onClose={() => {
          if (!createSaving) setCreateOpen(false);
        }}
        title="Buat alokasi stok"
        description="Pintu 1: isi cabang + staff. Pintu 2: cukup salah satu, sisanya dilengkapi staff saat buka shift."
        size="lg"
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11 sm:min-h-10"
              onClick={() => setCreateOpen(false)}
              disabled={createSaving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="create-allocation-form"
              className="min-h-11 sm:min-h-10"
              loading={createSaving}
            >
              Simpan alokasi ({createItems.length} produk ·{" "}
              {formatNumber(createTotalPcs)} pcs)
            </Button>
          </div>
        }
      >
        <form
          id="create-allocation-form"
          onSubmit={submitCreate}
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Cabang"
              htmlFor="create-branch"
              optional
              error={createFields.branchId}
            >
              <Select
                id="create-branch"
                value={createBranchId}
                onChange={(event) => changeCreateBranch(event.target.value)}
              >
                <option value="">Belum ditentukan (Pintu 2)</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} — {branch.businessUnitName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Staff"
              htmlFor="create-staff"
              optional
              error={createFields.staffId}
            >
              <Select
                id="create-staff"
                value={createStaffId}
                onChange={(event) => setCreateStaffId(event.target.value)}
              >
                <option value="">Belum ditentukan (Pintu 2)</option>
                {staff.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Tanggal alokasi"
              htmlFor="create-date"
              required
              error={createFields.allocationDate}
            >
              <Input
                id="create-date"
                type="date"
                value={createDate}
                onChange={(event) => setCreateDate(event.target.value)}
              />
            </Field>
            <Field
              label="Catatan"
              htmlFor="create-note"
              optional
              error={createFields.note}
            >
              <Input
                id="create-note"
                value={createNote}
                onChange={(event) => setCreateNote(event.target.value)}
                placeholder="mis. Titipan untuk shift pagi"
                maxLength={300}
              />
            </Field>
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2">
              <CalendarDays className="mt-0.5 size-4 shrink-0 text-[#a98f79]" />
              <p className="text-xs leading-relaxed text-muted-foreground">
                Tombol salin mengambil qty dari alokasi terakhir sebelum tanggal
                ini untuk tujuan yang sama.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={copyYesterday}
              loading={copying}
              className="min-h-11 shrink-0 sm:min-h-9"
            >
              <Copy className="size-3.5" />
              Salin dari kemarin
            </Button>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-ink">Qty per produk</p>
              <p className="text-xs text-muted-foreground">
                {formatNumber(createTotalPcs)} pcs total
              </p>
            </div>
            {createBranch ? (
              <p className="mb-2 rounded-lg bg-brand-soft/60 px-3 py-2 text-xs text-brand-dark">
                Menampilkan produk unit usaha{" "}
                <span className="font-semibold">
                  {createBranch.businessUnitName}
                </span>{" "}
                + produk bersama.
              </p>
            ) : (
              <p className="mb-2 rounded-lg bg-[#fffaf3] px-3 py-2 text-xs text-muted-foreground">
                Cabang belum dipilih (Pintu 2). Semua produk aktif ditampilkan;
                validasi unit usaha dilakukan saat shift dibuka.
              </p>
            )}
            <ProductQtyEditor
              products={createProducts}
              kitchenStock={kitchenStockMap}
              qty={createQty}
              onQtyChange={(productId, value) =>
                setCreateQty((current) => ({ ...current, [productId]: value }))
              }
            />
          </div>

          {createError ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span>{createError}</span>
            </div>
          ) : null}
        </form>
      </Modal>

      {/* Modal override */}
      <Modal
        open={Boolean(overrideId)}
        onClose={() => {
          if (!overrideSaving) {
            setOverrideId(null);
            setOverrideDetail(null);
          }
        }}
        title="Ubah kiriman stok"
        description={
          overrideDetail
            ? `Kiriman ${allocationDateLabel(overrideDetail.allocationDate)} belum diterima dan masih bisa diubah.`
            : "Mengambil rincian alokasi…"
        }
        size="lg"
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11 sm:min-h-10"
              onClick={() => setOverrideId(null)}
              disabled={overrideSaving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="override-allocation-form"
              className="min-h-11 sm:min-h-10"
              loading={overrideSaving}
              disabled={overrideLoading || !overrideDetail}
            >
              Simpan perubahan
            </Button>
          </div>
        }
      >
        {overrideLoading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Memuat rincian alokasi…
          </p>
        ) : overrideDetail ? (
          <form
            id="override-allocation-form"
            onSubmit={submitOverride}
            className="space-y-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Cabang" htmlFor="override-branch" optional>
                <Select
                  id="override-branch"
                  value={overrideBranchId}
                  onChange={(event) => changeOverrideBranch(event.target.value)}
                >
                  <option value="">Belum ditentukan (Pintu 2)</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name} — {branch.businessUnitName}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Staff" htmlFor="override-staff" optional>
                <Select
                  id="override-staff"
                  value={overrideStaffId}
                  onChange={(event) => setOverrideStaffId(event.target.value)}
                >
                  <option value="">Belum ditentukan (Pintu 2)</option>
                  {staff.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Catatan" htmlFor="override-note" optional>
              <Input
                id="override-note"
                value={overrideNote}
                onChange={(event) => setOverrideNote(event.target.value)}
                placeholder="Catatan untuk staff"
                maxLength={300}
              />
            </Field>
            <div>
              <p className="mb-2 text-sm font-bold text-ink">Qty per produk</p>
              {overrideBranch ? (
                <p className="mb-2 rounded-lg bg-brand-soft/60 px-3 py-2 text-xs text-brand-dark">
                  Produk difilter untuk unit usaha{" "}
                  <span className="font-semibold">
                    {overrideBranch.businessUnitName}
                  </span>{" "}
                  + produk bersama.
                </p>
              ) : null}
              <ProductQtyEditor
                products={overrideProducts}
                qty={overrideQty}
                onQtyChange={(productId, value) =>
                  setOverrideQty((current) => ({
                    ...current,
                    [productId]: value,
                  }))
                }
              />
            </div>
            {overrideError ? (
              <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                <span>{overrideError}</span>
              </div>
            ) : null}
          </form>
        ) : (
          <p className="py-8 text-center text-sm text-berry">
            Rincian alokasi gagal dimuat. Tutup lalu coba lagi.
          </p>
        )}
      </Modal>

      {/* Modal batalkan */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => {
          if (!cancelSaving) setCancelTarget(null);
        }}
        title="Batalkan alokasi stok"
        description="Alokasi yang dibatalkan tidak bisa dipakai staff untuk membuka shift."
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setCancelTarget(null)}
              disabled={cancelSaving}
            >
              Kembali
            </Button>
            <Button
              type="submit"
              form="cancel-allocation-form"
              variant="danger"
              className="flex-1"
              loading={cancelSaving}
            >
              Batalkan alokasi
            </Button>
          </div>
        }
      >
        <form
          id="cancel-allocation-form"
          onSubmit={submitCancel}
          className="space-y-3"
        >
          {cancelTarget ? (
            <div className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3 text-sm">
              <p className="font-semibold text-ink">
                {allocationDateLabel(cancelTarget.allocationDate)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {cancelTarget.branchName ?? "Cabang belum ditentukan"} ·{" "}
                {cancelTarget.staffName ?? "Staff belum ditentukan"} ·{" "}
                {cancelTarget.itemCount} produk
              </p>
            </div>
          ) : null}
          <Field label="Alasan pembatalan" htmlFor="cancel-reason" required>
            <Textarea
              id="cancel-reason"
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              placeholder="Jelaskan alasan, minimal 10 karakter…"
              maxLength={300}
            />
          </Field>
          {cancelError ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span>{cancelError}</span>
            </div>
          ) : null}
        </form>
      </Modal>

      {/* Modal kirim restock */}
      <Modal
        open={sendOpen}
        onClose={() => {
          if (!sendSaving) setSendOpen(false);
        }}
        title={sendRequestId ? "Kirim restock dari request" : "Kirim restock langsung"}
        description="Kirim tambahan produk dan barang pendukung ke shift yang sedang berjalan. Qty bisa diubah sebelum dikirim."
        size="lg"
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11 sm:min-h-10"
              onClick={() => setSendOpen(false)}
              disabled={sendSaving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="send-restock-form"
              className="min-h-11 sm:min-h-10"
              loading={sendSaving}
            >
              <Send className="size-4" />
              Kirim ({sendItems.length} produk
              {sendMaterialCount > 0 ? ` + ${sendMaterialCount} barang` : ""} ·{" "}
              {formatNumber(sendTotalPcs)} pcs)
            </Button>
          </div>
        }
      >
        <form id="send-restock-form" onSubmit={submitSend} className="space-y-4">
          {sendRequestId ? (
            <div className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3 text-sm">
              <p className="font-semibold text-ink">Menjawab request staff</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Shift & tujuan sudah terkunci. Ubah qty bila stok tersedia
                berbeda dari permintaan.
              </p>
            </div>
          ) : (
            <Field label="Shift tujuan" htmlFor="send-shift" required>
              <Select
                id="send-shift"
                value={sendShiftId}
                onChange={(event) => changeSendShift(event.target.value)}
              >
                <option value="">Pilih shift yang sedang berjalan</option>
                {openShifts.map((shift) => (
                  <option key={shift.id} value={shift.id}>
                    {shift.branchName} ({shift.businessUnitName}) ·{" "}
                    {shift.staffName} · buka {formatTime(shift.openedAt)}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          <Field label="Catatan" htmlFor="send-note" optional>
            <Input
              id="send-note"
              value={sendNote}
              onChange={(event) => setSendNote(event.target.value)}
              placeholder="mis. Kirim tambahan dari dapur"
              maxLength={300}
            />
          </Field>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-ink">Qty per produk</p>
              <p className="text-xs text-muted-foreground">
                {formatNumber(sendTotalPcs)} pcs total
              </p>
            </div>
            {sendShift ? (
              <p className="mb-2 rounded-lg bg-brand-soft/60 px-3 py-2 text-xs text-brand-dark">
                Produk difilter untuk unit usaha{" "}
                <span className="font-semibold">
                  {sendShift.businessUnitName}
                </span>{" "}
                + produk bersama.
              </p>
            ) : null}
            <ProductQtyEditor
              products={sendProducts}
              kitchenStock={kitchenStockMap}
              qty={sendQty}
              onQtyChange={(productId, value) =>
                setSendQty((current) => ({ ...current, [productId]: value }))
              }
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-ink">
                Qty barang pendukung
              </p>
              <p className="text-xs text-muted-foreground">
                {sendMaterialCount} barang dipilih
              </p>
            </div>
            <MaterialQtyEditor
              materials={sendMaterials}
              qty={sendMaterialQty}
              onQtyChange={(rawMaterialId, value) =>
                setSendMaterialQty((current) => ({
                  ...current,
                  [rawMaterialId]: value,
                }))
              }
            />
          </div>

          {sendError ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span>{sendError}</span>
            </div>
          ) : null}
        </form>
      </Modal>

      {/* Modal tolak request restock */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => {
          if (!rejectSaving) setRejectTarget(null);
        }}
        title="Tolak request restock"
        description="Staff akan melihat request ini sudah ditolak dan tidak bisa menerima stok."
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setRejectTarget(null)}
              disabled={rejectSaving}
            >
              Kembali
            </Button>
            <Button
              type="submit"
              form="reject-restock-form"
              variant="danger"
              className="flex-1"
              loading={rejectSaving}
            >
              Tolak request
            </Button>
          </div>
        }
      >
        <form
          id="reject-restock-form"
          onSubmit={submitReject}
          className="space-y-3"
        >
          {rejectTarget ? (
            <div className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3 text-sm">
              <p className="font-semibold text-ink">
                {rejectTarget.staffName} · {rejectTarget.branchName}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {[
                  ...rejectTarget.items.map(
                    (item) => `${item.productName} ×${item.requestedQty}`,
                  ),
                  ...rejectTarget.materials.map(
                    (material) =>
                      `${material.materialName} ${formatOutletQty(material.requestedQty, material)}`,
                  ),
                ].join(", ")}
              </p>
            </div>
          ) : null}
          <Field label="Alasan penolakan" htmlFor="reject-reason" required>
            <Textarea
              id="reject-reason"
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value)}
              placeholder="Jelaskan alasan, minimal 10 karakter…"
              maxLength={300}
            />
          </Field>
          {rejectError ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span>{rejectError}</span>
            </div>
          ) : null}
        </form>
      </Modal>

      {/* Modal review selisih */}
      <Modal
        open={Boolean(resolveId)}
        onClose={() => {
          if (!resolveSaving) {
            setResolveId(null);
            setResolveDetail(null);
          }
        }}
        title="Review selisih terima"
        description={
          resolveDetail
            ? "Bandingkan angka admin dengan laporan fisik staff sebelum memilih keputusan."
            : "Mengambil rincian selisih…"
        }
        size="lg"
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11 sm:min-h-10"
              onClick={() => setResolveId(null)}
              disabled={Boolean(resolveSaving)}
            >
              Tutup
            </Button>
            <Button
              variant="dark"
              className="min-h-11 sm:min-h-10"
              onClick={() => submitResolve("KEEP_ADMIN")}
              loading={resolveSaving === "KEEP_ADMIN"}
              disabled={Boolean(resolveSaving) || resolveLoading || !resolveDetail}
            >
              Pertahankan Angka Admin
            </Button>
            <Button
              className="min-h-11 sm:min-h-10"
              onClick={() => submitResolve("APPROVE_STAFF")}
              loading={resolveSaving === "APPROVE_STAFF"}
              disabled={Boolean(resolveSaving) || resolveLoading || !resolveDetail}
            >
              <Check className="size-4" />
              Setujui Angka Staff
            </Button>
          </div>
        }
      >
        {resolveLoading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Memuat rincian selisih…
          </p>
        ) : resolveDetail ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-sun/30 bg-sun-soft px-3.5 py-3">
              <p className="text-sm font-bold text-[#8a6107]">
                Stok kasir tetap memakai angka admin
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-[#8a6107]">
                Angka staff baru dipakai setelah tombol Setujui Angka Staff
                berhasil. Jika qty sudah terlanjur terjual melebihi angka staff,
                sistem akan menolak dengan aman.
              </p>
            </div>

            <div className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                Catatan selisih dari staff
              </p>
              <p className="mt-1 text-sm leading-relaxed text-ink">
                {resolveDetail.discrepancyNote ??
                  "Staff tidak menuliskan catatan tambahan."}
              </p>
            </div>

            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs font-bold tracking-wide text-muted-foreground uppercase">
                    <th className="py-2 pr-3">Produk</th>
                    <th className="px-3 py-2 text-right">Admin</th>
                    <th className="px-3 py-2 text-right">Lapor Staff</th>
                    <th className="px-3 py-2 text-right">Selisih</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {resolveDetail.items.map((item) => {
                    const reported = item.reportedQty;
                    const diff =
                      reported === null ? null : reported - item.allocatedQty;
                    return (
                      <tr key={item.id}>
                        <td className="py-2 pr-3 font-medium text-ink">
                          {item.productName}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {formatNumber(item.allocatedQty)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold">
                          {reported === null ? "—" : formatNumber(reported)}
                        </td>
                        <td
                          className={cn(
                            "px-3 py-2 text-right font-bold",
                            diff === null || diff === 0
                              ? "text-muted-foreground"
                              : "text-berry",
                          )}
                        >
                          {diff === null
                            ? "—"
                            : `${diff > 0 ? "+" : ""}${formatNumber(diff)}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="space-y-2 sm:hidden">
              {resolveDetail.items.map((item) => {
                const reported = item.reportedQty;
                const diff =
                  reported === null ? null : reported - item.allocatedQty;
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-line bg-white px-3 py-2.5"
                  >
                    <p className="text-sm font-semibold text-ink">
                      {item.productName}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">
                        Admin <strong>{item.allocatedQty}</strong> · Staff{" "}
                        <strong>{reported === null ? "—" : reported}</strong>
                      </span>
                      <span
                        className={cn(
                          "font-bold",
                          diff === null || diff === 0
                            ? "text-muted-foreground"
                            : "text-berry",
                        )}
                      >
                        {diff === null
                          ? "—"
                          : `Selisih ${diff > 0 ? "+" : ""}${diff}`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {resolveDetail.materials.length > 0 ? (
              <div className="space-y-2">
                <p className="text-sm font-bold text-ink">
                  Barang pendukung
                </p>
                <div className="overflow-x-auto rounded-xl border border-line bg-white">
                  <table className="w-full min-w-[420px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-line text-xs font-bold tracking-wide text-muted-foreground uppercase">
                        <th className="py-2 pr-3 pl-3">Barang</th>
                        <th className="px-3 py-2 text-right">Dikirim</th>
                        <th className="px-3 py-2 text-right">Lapor Staff</th>
                        <th className="px-3 py-2 text-right">Selisih</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/70">
                      {resolveDetail.materials.map((material) => {
                        const diff =
                          material.reportedQty === null
                            ? null
                            : material.reportedQty - material.sentQty;
                        return (
                          <tr key={material.id}>
                            <td className="py-2 pr-3 pl-3 font-medium text-ink">
                              {material.materialName}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {formatOutletQty(material.sentQty, material)}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold">
                              {material.reportedQty === null
                                ? "—"
                                : formatOutletQty(
                                    material.reportedQty,
                                    material,
                                  )}
                            </td>
                            <td
                              className={cn(
                                "px-3 py-2 text-right font-bold",
                                diff === null || diff === 0
                                  ? "text-muted-foreground"
                                  : "text-berry",
                              )}
                            >
                              {diff === null
                                ? "—"
                                : `${diff > 0 ? "+" : ""}${diff} ${material.usageUnit}`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            <Field label="Catatan resolusi" htmlFor="resolve-note" optional>
              <Textarea
                id="resolve-note"
                value={resolveNote}
                onChange={(event) => setResolveNote(event.target.value)}
                placeholder="mis. Barang kurang 2 pcs karena rusak saat dibawa"
                maxLength={300}
              />
            </Field>

            {resolveError ? (
              <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                <span>{resolveError}</span>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-berry">
            Rincian selisih gagal dimuat. Tutup lalu coba lagi.
          </p>
        )}
      </Modal>

      {/* Modal koreksi alokasi stok */}
      <Modal
        open={Boolean(correctId)}
        onClose={() => {
          if (!correctSaving) {
            setCorrectId(null);
            setCorrectDetail(null);
          }
        }}
        title="Koreksi alokasi stok"
        description={
          correctDetail
            ? "Sesuaikan qty produk pada alokasi yang sudah diterima. Stok shift dan laporan akan diperbarui."
            : "Mengambil rincian alokasi…"
        }
        size="lg"
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11 sm:min-h-10"
              onClick={() => {
                setCorrectId(null);
                setCorrectDetail(null);
              }}
              disabled={correctSaving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="correct-allocation-form"
              className="min-h-11 sm:min-h-10"
              loading={correctSaving}
              disabled={
                correctSaving ||
                correctLoading ||
                !correctDetail ||
                !hasCorrectChanges
              }
            >
              Simpan koreksi
            </Button>
          </div>
        }
      >
        {correctLoading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Memuat rincian alokasi…
          </p>
        ) : correctDetail ? (
          <form
            id="correct-allocation-form"
            onSubmit={submitCorrect}
            className="space-y-4"
          >
            <div className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-ink">
                  {allocationDateLabel(correctDetail.allocationDate)} ·{" "}
                  {correctDetail.type === "INITIAL" ? "Stok awal" : "Restock"}
                </p>
                <Badge
                  tone={
                    correctDetail.shiftStatus === "CLOSED"
                      ? "warning"
                      : correctDetail.shiftStatus === "OPEN"
                        ? "success"
                        : "neutral"
                  }
                  className="px-2 py-0.5 text-xs"
                >
                  {correctDetail.shiftStatus === "CLOSED"
                    ? "Shift ditutup"
                    : correctDetail.shiftStatus === "OPEN"
                      ? "Shift berjalan"
                      : (correctDetail.shiftStatus ?? "—")}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {correctDetail.branchName ?? "Cabang belum ditentukan"} ·{" "}
                {correctDetail.staffName ?? "Staff belum ditentukan"}
              </p>
            </div>

            {correctDetail.shiftStatus === "CLOSED" ? (
              <div className="flex items-start gap-2 rounded-xl border border-sun/30 bg-sun-soft px-3.5 py-3 text-xs leading-relaxed text-[#8a6107]">
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-bold">Shift sudah ditutup</p>
                  <p className="mt-0.5">
                    Koreksi akan memperbarui stok shift dan laporan stok terkait
                    secara otomatis.
                  </p>
                </div>
              </div>
            ) : null}

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-ink">
                  Item alokasi saat ini ({correctDetail.items.length})
                </p>
                <p className="text-xs text-muted-foreground">
                  Set ke 0 untuk menghapus item
                </p>
              </div>
              <div className="space-y-2">
                {correctDetail.items.map((item) => {
                  const effectiveQty = item.approvedQty ?? item.allocatedQty;
                  const value = correctQty[item.productId] ?? effectiveQty;
                  const showOriginal =
                    item.allocatedQty !== effectiveQty ||
                    value !== item.allocatedQty;
                  return (
                    <div
                      key={item.id}
                      className={cn(
                        "flex items-center gap-2.5 rounded-xl border px-3 py-2.5",
                        value !== effectiveQty
                          ? "border-brand/40 bg-brand-soft/40"
                          : "border-line bg-white",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">
                          {item.productName}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="text-xs text-muted-foreground">
                            Saat ini: <strong>{formatNumber(effectiveQty)}</strong>{" "}
                            pcs
                          </span>
                          {showOriginal ? (
                            <span className="text-xs text-muted-foreground">
                              · Awal {formatNumber(item.allocatedQty)} pcs
                            </span>
                          ) : null}
                          {item.soldQty > 0 ? (
                            <Badge
                              tone="warning"
                              className="px-1.5 py-0.5 text-[11px]"
                            >
                              Terjual {formatNumber(item.soldQty)} pcs
                            </Badge>
                          ) : null}
                          {item.productionBatchCode ? (
                            <Badge
                              tone="outline"
                              className="px-1.5 py-0.5 font-mono text-[10px]"
                            >
                              {item.productionBatchCode}
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                      <div className="w-32 shrink-0">
                        <QtyStepper
                          value={value}
                          min={0}
                          onChange={(next) =>
                            setCorrectQty((current) => ({
                              ...current,
                              [item.productId]: next,
                            }))
                          }
                          label={item.productName}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {correctAdditionalProducts.length > 0 ? (
              <div>
                <p className="mb-2 text-sm font-bold text-ink">
                  Tambah produk lain
                </p>
                <ProductQtyEditor
                  products={correctAdditionalProducts}
                  kitchenStock={kitchenStockMap}
                  qty={correctQty}
                  onQtyChange={(productId, value) =>
                    setCorrectQty((current) => ({
                      ...current,
                      [productId]: value,
                    }))
                  }
                />
              </div>
            ) : null}

            {correctChanges.length > 0 ? (
              <div className="rounded-xl border border-brand/25 bg-brand-soft/40 px-3.5 py-3">
                <p className="text-xs font-bold tracking-wide text-brand-dark uppercase">
                  Ringkasan perubahan ({correctChanges.length} produk)
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {correctChanges.map((change) => {
                    const delta = change.toQty - change.fromQty;
                    return (
                      <span
                        key={change.productId}
                        className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink"
                      >
                        <span>{change.productName}</span>
                        <Badge
                          tone={
                            change.kind === "new" || change.kind === "plus"
                              ? "success"
                              : change.kind === "zero"
                                ? "danger"
                                : "warning"
                          }
                          className="px-1.5 py-0 text-[10px]"
                        >
                          {change.kind === "new"
                            ? `baru +${formatNumber(change.toQty)}`
                            : change.kind === "zero"
                              ? "0"
                              : `${delta > 0 ? "+" : ""}${formatNumber(delta)}`}
                        </Badge>
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <Field label="Alasan koreksi" htmlFor="correct-reason" required>
              <Textarea
                id="correct-reason"
                value={correctReason}
                onChange={(event) => setCorrectReason(event.target.value)}
                placeholder="Jelaskan alasan koreksi, minimal 10 karakter…"
                maxLength={300}
              />
            </Field>

            {correctError ? (
              <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                <span>{correctError}</span>
              </div>
            ) : null}
          </form>
        ) : (
          <p className="py-8 text-center text-sm text-berry">
            Rincian alokasi gagal dimuat. Tutup lalu coba lagi.
          </p>
        )}
      </Modal>
    </div>
  );
}

function AllocationActions({
  row,
  onOverride,
  onCancel,
  onResolve,
  onCorrect,
  align = "left",
}: {
  row: AllocationAdminRow;
  onOverride: (row: AllocationAdminRow) => void;
  onCancel: (row: AllocationAdminRow) => void;
  onResolve: (row: AllocationAdminRow) => void;
  onCorrect: (row: AllocationAdminRow) => void;
  align?: "left" | "right";
}) {
  const canCorrect =
    (row.status === "RECEIVED" || row.status === "RESOLVED") &&
    Boolean(row.shiftId) &&
    row.shiftStatus !== "CANCELLED";

  return (
    <div
      className={cn(
        "mt-3 flex flex-wrap items-center gap-2 sm:mt-0",
        align === "right" && "justify-end",
      )}
    >
      {row.status === "PENDING" ? (
        <>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onOverride(row)}
            className="min-h-11 sm:min-h-8"
          >
            Ubah kiriman
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => onCancel(row)}
            className="min-h-11 sm:min-h-8"
          >
            Batalkan
          </Button>
        </>
      ) : null}
      {row.status === "DISCREPANCY" ? (
        <Button
          variant="dark"
          size="sm"
          onClick={() => onResolve(row)}
          className="min-h-11 sm:min-h-8"
        >
          Review selisih
        </Button>
      ) : null}
      {canCorrect ? (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onCorrect(row)}
          className="min-h-11 sm:min-h-8"
        >
          Koreksi
        </Button>
      ) : null}
      {row.shiftId ? (
        <Link
          href={`/shifts/${row.shiftId}`}
          className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-xs font-semibold text-brand transition hover:bg-brand-soft sm:min-h-8"
        >
          Lihat shift
        </Link>
      ) : null}
    </div>
  );
}
