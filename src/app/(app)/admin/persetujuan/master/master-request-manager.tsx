"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Check,
  CircleAlert,
  ClipboardList,
  Cookie,
  Store,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  BulkSelectAllCheckbox,
  BulkSelectionProvider,
  BulkSelectRowCheckbox,
  useBulkSelection,
} from "@/components/bulk-selection";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Modal } from "@/components/ui/modal";
import {
  formatBulkToastMessage,
  type BulkApprovalResult,
} from "@/lib/bulk-approval";
import { apiRequest } from "@/lib/client-api";
import { formatDateTime, formatRupiah, PRODUCT_CATEGORIES } from "@/lib/format";
import type { BusinessUnitListItem } from "@/queries/business-units";
import type { MasterRequestRow } from "@/queries/master-requests";

type ProductPayload = {
  name: string;
  category: string;
  sellPrice: number;
  businessUnitId?: string | null;
  note?: string;
};

type BranchPayload = {
  name: string;
  address?: string;
  businessUnitId?: string | null;
  note?: string;
};

type Props = {
  requests: MasterRequestRow[];
  mode: "pending" | "history";
  businessUnits: BusinessUnitListItem[];
};

function typeLabel(type: MasterRequestRow["type"]) {
  return type === "PRODUCT" ? "Produk" : "Cabang";
}

function statusBadge(status: MasterRequestRow["status"]) {
  if (status === "APPROVED") {
    return (
      <Badge tone="success" dot>
        Disetujui
      </Badge>
    );
  }
  if (status === "REJECTED") {
    return (
      <Badge tone="danger" dot>
        Ditolak
      </Badge>
    );
  }
  return (
    <Badge tone="warning" dot>
      Menunggu
    </Badge>
  );
}

export function MasterRequestManager({
  requests,
  mode,
  businessUnits,
}: Props) {
  const selectableIds = useMemo(
    () => requests.map((request) => request.id),
    [requests],
  );

  return (
    <BulkSelectionProvider selectableIds={selectableIds}>
      <MasterRequestManagerBody
        requests={requests}
        mode={mode}
        businessUnits={businessUnits}
      />
    </BulkSelectionProvider>
  );
}

function MasterRequestManagerBody({
  requests,
  mode,
  businessUnits,
}: Props) {
  const router = useRouter();
  const {
    selectedIds,
    selectedCount,
    clear,
  } = useBulkSelection();
  const [bulkDecision, setBulkDecision] = useState<
    "APPROVED" | "REJECTED" | null
  >(null);  const [bulkNote, setBulkNote] = useState("");
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [approveRow, setApproveRow] = useState<MasterRequestRow | null>(null);
  const [rejectRow, setRejectRow] = useState<MasterRequestRow | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>(PRODUCT_CATEGORIES[0]);
  const [sellPrice, setSellPrice] = useState(0);
  const [hpp, setHpp] = useState(0);
  const [address, setAddress] = useState("");
  const [businessUnitId, setBusinessUnitId] = useState("");
  const [note, setNote] = useState("");
  const [rejectNote, setRejectNote] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<"APPROVED" | "REJECTED" | null>(null);

  const selectedUnits = useMemo(() => {
    const units = new Set<string>();
    for (const request of requests) {
      if (!selectedIds.includes(request.id)) continue;
      units.add(
        request.businessUnitName ??
          (request.type === "PRODUCT" ? "Semua usaha" : "Unit belum dipilih"),
      );
    }
    return [...units];
  }, [requests, selectedIds]);

  function defaultUnitId(row: MasterRequestRow) {
    const payload = row.payload as ProductPayload | BranchPayload;
    if (payload.businessUnitId) return payload.businessUnitId;
    if (row.type === "PRODUCT") return "";
    return (
      businessUnits.find((unit) => unit.code === "CIMOL" && unit.isActive)
        ?.id ??
      businessUnits.find((unit) => unit.isActive)?.id ??
      ""
    );
  }

  function openApprove(row: MasterRequestRow) {
    if (row.type === "PRODUCT") {
      const payload = row.payload as ProductPayload;
      setName(payload.name);
      setCategory(payload.category);
      setSellPrice(payload.sellPrice);
      setHpp(0);
      setAddress("");
    } else {
      const payload = row.payload as BranchPayload;
      setName(payload.name);
      setCategory(PRODUCT_CATEGORIES[0]);
      setSellPrice(0);
      setHpp(0);
      setAddress(payload.address ?? "");
    }
    setBusinessUnitId(defaultUnitId(row));
    setNote("");
    setFields({});
    setError(null);
    setApproveRow(row);
  }

  function openReject(row: MasterRequestRow) {
    setRejectNote("");
    setFields({});
    setError(null);
    setRejectRow(row);
  }

  async function submitApprove() {
    if (!approveRow || saving) return;
    if (approveRow.type === "BRANCH" && !businessUnitId) {
      setFields({ businessUnitId: "Pilih unit usaha terlebih dahulu." });
      return;
    }
    setSaving("APPROVED");
    setError(null);
    setFields({});

    const body =
      approveRow.type === "PRODUCT"
        ? {
            decision: "APPROVED",
            name,
            category,
            sellPrice,
            hpp,
            businessUnitId: businessUnitId || null,
            note: note.trim() || undefined,
          }
        : {
            decision: "APPROVED",
            name,
            address: address.trim() || undefined,
            businessUnitId,
            note: note.trim() || undefined,
          };

    const result = await apiRequest<{ request: MasterRequestRow }>(
      `/api/admin/master-requests/${approveRow.id}/review`,
      { method: "POST", json: body },
    );
    setSaving(null);

    if (!result.ok) {
      if (
        result.status === 409 &&
        (!result.fields || Object.keys(result.fields).length === 0)
      ) {
        toast.error(result.error);
        setApproveRow(null);
        router.refresh();
        return;
      }
      setError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    toast.success(
      approveRow.type === "PRODUCT"
        ? "Pengajuan disetujui. Produk baru sudah dibuat."
        : "Pengajuan disetujui. Cabang baru sudah dibuat.",
    );
    setApproveRow(null);
    router.refresh();
  }

  async function submitReject() {
    if (!rejectRow || saving) return;
    setSaving("REJECTED");
    setError(null);
    setFields({});

    const result = await apiRequest(
      `/api/admin/master-requests/${rejectRow.id}/review`,
      {
        method: "POST",
        json: { decision: "REJECTED", note: rejectNote.trim() },
      },
    );
    setSaving(null);

    if (!result.ok) {
      if (
        result.status === 409 &&
        (!result.fields || Object.keys(result.fields).length === 0)
      ) {
        toast.error(result.error);
        setRejectRow(null);
        router.refresh();
        return;
      }
      setError(result.fields?.note ?? result.error);
      setFields(result.fields ?? {});
      return;
    }

    toast.success("Pengajuan ditolak. Alasan sudah dicatat.");
    setRejectRow(null);
    router.refresh();
  }

  function openBulk(decision: "APPROVED" | "REJECTED") {
    setBulkNote("");
    setBulkError(null);
    setBulkDecision(decision);
  }

  async function submitBulk() {
    if (!bulkDecision || bulkSaving) return;
    const trimmed = bulkNote.trim();
    if (bulkDecision === "REJECTED" && trimmed.length < 3) {
      setBulkError("Tulis alasan penolakan minimal 3 karakter.");
      return;
    }

    setBulkSaving(true);
    setBulkError(null);
    const result = await apiRequest<BulkApprovalResult>(
      "/api/admin/master-requests/bulk",
      {
        method: "POST",
        json: {
          ids: selectedIds,
          decision: bulkDecision,
          note: trimmed || undefined,
        },
      },
    );
    setBulkSaving(false);

    if (!result.ok) {
      setBulkError(result.fields?.note ?? result.error);
      return;
    }

    const message = formatBulkToastMessage(
      "pengajuan",
      bulkDecision === "APPROVED" ? "disetujui" : "ditolak",
      result.data,
    );
    if (result.data.failed.length === 0) {
      toast.success(message);
    } else if (result.data.succeeded.length === 0) {
      toast.error(message);
    } else {
      toast.warning(message);
    }

    if (
      result.data.succeeded.length > 0 ||
      result.data.failed.length > 0
    ) {
      setBulkDecision(null);
      setBulkNote("");
      clear();
      router.refresh();
    }
  }

  if (requests.length === 0) {
    return (
      <div className="card p-4 sm:p-5">
        <EmptyState
          icon={<ClipboardList className="size-5" />}
          title={
            mode === "pending"
              ? "Tidak ada pengajuan menunggu"
              : "Belum ada riwayat pengajuan"
          }
          description={
            mode === "pending"
              ? "Semua pengajuan produk dan cabang sudah diproses."
              : "Pengajuan yang sudah disetujui atau ditolak akan tampil di sini."
          }
        />
      </div>
    );
  }

  return (
    <>
      {mode === "pending" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
            <BulkSelectAllCheckbox
              label={`Pilih semua pengajuan (${requests.length})`}
            />
            Pilih semua ({requests.length})
          </label>
          {selectedCount > 0 ? (
            <span className="text-xs font-semibold text-muted-foreground">
              {selectedCount} dipilih
              {selectedUnits.length > 0
                ? ` · ${selectedUnits.join(", ")}`
                : ""}
            </span>
          ) : null}
        </div>
      ) : null}

      {mode === "pending" && selectedCount > 0 ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-brand/30 bg-[#fff8ef] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-semibold text-ink">
            {selectedCount} pengajuan dipilih
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={clear}
              disabled={bulkSaving}
            >
              Batal pilih
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => openBulk("REJECTED")}
              disabled={bulkSaving}
            >
              <X className="size-3.5" />
              Tolak semua
            </Button>
            <Button
              size="sm"
              onClick={() => openBulk("APPROVED")}
              disabled={bulkSaving}
            >
              <Check className="size-3.5" />
              Setujui semua
            </Button>
          </div>
        </div>
      ) : null}

      {/* Desktop table */}
      <section className="card hidden overflow-hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left">
            <thead className="bg-[#fffaf3]">
              <tr className="border-b border-line/70 text-xs font-bold tracking-wide text-muted-foreground uppercase">
                {mode === "pending" ? (
                  <th className="w-10 py-3 pr-0 pl-4 sm:pl-5">
                    <span className="sr-only">Pilih</span>
                  </th>
                ) : null}
                <th className="px-4 py-3 sm:px-5">Pengajuan</th>
                <th className="px-3 py-3">Pemohon</th>
                <th className="px-3 py-3">Diajukan</th>
                <th className="px-3 py-3">Status</th>
                {mode === "pending" ? (
                  <th className="px-4 py-3 text-right sm:px-5">Keputusan</th>
                ) : (
                  <th className="px-4 py-3 sm:px-5">Catatan admin</th>
                )}
              </tr>
            </thead>
            <tbody>
              {requests.map((row) => {
                const payload =
                  row.type === "PRODUCT"
                    ? (row.payload as ProductPayload)
                    : (row.payload as BranchPayload);
                const unitName =
                  row.businessUnitName ??
                  (row.type === "PRODUCT"
                    ? "Semua usaha"
                    : "Unit belum dipilih");
                return (
                  <tr
                    key={row.id}
                    className="border-b border-line/60 align-top last:border-0 hover:bg-[#fffaf3]"
                  >
                    {mode === "pending" ? (
                      <td className="w-10 py-4 pr-0 pl-4 sm:pl-5">
                        <BulkSelectRowCheckbox
                          id={row.id}
                          label={`Pilih pengajuan ${payload.name}`}
                        />
                      </td>
                    ) : null}
                    <td className="px-4 py-4 sm:px-5">
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-[#f8f1e8] text-[#8d7662]">
                          {row.type === "PRODUCT" ? (
                            <Cookie className="size-4" />
                          ) : (
                            <Store className="size-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
                            <span className="break-words">{payload.name}</span>
                            <Badge tone="neutral" className="px-1.5 py-0.5 text-xs">
                              {typeLabel(row.type)}
                            </Badge>
                            <Badge tone="brand" className="px-1.5 py-0.5 text-xs">
                              <Building2 className="size-3" />
                              {unitName}
                            </Badge>
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {row.type === "PRODUCT" ? (
                              <>
                                {(payload as ProductPayload).category} · estimasi{" "}
                                {formatRupiah((payload as ProductPayload).sellPrice)}
                              </>
                            ) : (
                              (payload as BranchPayload).address || "Alamat belum diisi"
                            )}
                          </p>
                          {payload.note ? (
                            <p className="mt-0.5 text-xs text-muted-foreground italic">
                              “{payload.note}”
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-4 text-sm text-ink">
                      {row.requestedByName ?? "Staff"}
                    </td>
                    <td className="px-3 py-4 text-sm text-muted-foreground">
                      {formatDateTime(row.createdAt)}
                    </td>
                    <td className="px-3 py-4">
                      <div className="space-y-1">
                        {statusBadge(row.status)}
                        {row.reviewedAt ? (
                          <p className="text-xs text-muted-foreground">
                            {row.reviewedByName ?? "Admin"} ·{" "}
                            {formatDateTime(row.reviewedAt)}
                          </p>
                        ) : null}
                      </div>
                    </td>
                    {mode === "pending" ? (
                      <td className="px-4 py-4 sm:px-5">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            className="min-h-11 text-sm sm:min-h-9"
                            onClick={() => openReject(row)}
                            disabled={saving !== null}
                          >
                            <X className="size-3.5" />
                            Tolak
                          </Button>
                          <Button
                            size="sm"
                            className="min-h-11 text-sm sm:min-h-9"
                            onClick={() => openApprove(row)}
                            disabled={saving !== null}
                          >
                            <Check className="size-3.5" />
                            Setujui &amp; Buat
                          </Button>
                        </div>
                      </td>
                    ) : (
                      <td className="px-4 py-4 text-sm text-muted-foreground sm:px-5">
                        {row.reviewNote ? (
                          <span className="italic">“{row.reviewNote}”</span>
                        ) : (
                          "—"
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Mobile cards */}
      <div className="space-y-3 md:hidden">
        {requests.map((row) => {
          const payload =
            row.type === "PRODUCT"
              ? (row.payload as ProductPayload)
              : (row.payload as BranchPayload);
          const unitName =
            row.businessUnitName ??
            (row.type === "PRODUCT" ? "Semua usaha" : "Unit belum dipilih");
          return (
            <article key={row.id} className="card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  {mode === "pending" ? (
                    <BulkSelectRowCheckbox
                      id={row.id}
                      label={`Pilih pengajuan ${payload.name}`}
                    />
                  ) : null}
                  <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-[#f8f1e8] text-[#8d7662]">
                    {row.type === "PRODUCT" ? (
                      <Cookie className="size-4" />
                    ) : (
                      <Store className="size-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="break-words text-sm font-bold text-ink">
                      {payload.name}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                      {typeLabel(row.type)} · {unitName} · diajukan{" "}
                      {row.requestedByName ?? "Staff"}
                    </p>
                  </div>
                </div>
                {statusBadge(row.status)}
              </div>

              <div className="mt-3 rounded-xl bg-[#fffaf3] px-3 py-2 text-sm text-ink">
                {row.type === "PRODUCT" ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">
                      {(payload as ProductPayload).category}
                    </span>
                    <span className="font-semibold">
                      Estimasi {formatRupiah((payload as ProductPayload).sellPrice)}
                    </span>
                  </div>
                ) : (
                  <span className="text-muted-foreground">
                    {(payload as BranchPayload).address || "Alamat belum diisi"}
                  </span>
                )}
              </div>

              {payload.note ? (
                <p className="mt-2 text-xs text-muted-foreground italic">
                  “{payload.note}”
                </p>
              ) : null}

              <p className="mt-2 text-xs text-muted-foreground">
                {formatDateTime(row.createdAt)}
                {row.reviewedAt
                  ? ` · diproses ${formatDateTime(row.reviewedAt)}${
                      row.reviewedByName ? ` oleh ${row.reviewedByName}` : ""
                    }`
                  : ""}
              </p>

              {mode === "pending" ? (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <Button
                    variant="secondary"
                    className="min-h-11 flex-1"
                    onClick={() => openReject(row)}
                    disabled={saving !== null}
                  >
                    <X className="size-4" />
                    Tolak
                  </Button>
                  <Button
                    className="min-h-11 flex-1"
                    onClick={() => openApprove(row)}
                    disabled={saving !== null}
                  >
                    <Check className="size-4" />
                    Setujui &amp; Buat
                  </Button>
                </div>
              ) : row.reviewNote ? (
                <p className="mt-2 rounded-xl bg-[#fffaf3] px-3 py-2 text-sm text-muted-foreground italic">
                  Catatan admin: “{row.reviewNote}”
                </p>
              ) : null}
            </article>
          );
        })}
      </div>

      {/* Approve modal */}
      <Modal
        open={approveRow !== null}
        onClose={() => {
          if (!saving) setApproveRow(null);
        }}
        title={
          approveRow?.type === "PRODUCT"
            ? "Setujui & buat produk"
            : "Setujui & buat cabang"
        }
        description={
          approveRow?.type === "PRODUCT"
            ? "Lengkapi harga jual resmi dan HPP sebelum produk dibuat. Nama & kategori boleh dikoreksi."
            : "Lengkapi nama & alamat cabang sebelum cabang dibuat."
        }
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setApproveRow(null)}
              disabled={saving !== null}
            >
              Batal
            </Button>
            <Button
              className="flex-1"
              onClick={submitApprove}
              loading={saving === "APPROVED"}
              disabled={saving !== null}
            >
              Setujui &amp; Buat
            </Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <Field
            label={approveRow?.type === "PRODUCT" ? "Nama produk" : "Nama cabang"}
            htmlFor="master-approve-name"
            required
            error={fields.name}
          >
            <Input
              id="master-approve-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={approveRow?.type === "PRODUCT" ? 80 : 60}
              autoFocus
            />
          </Field>

          <Field
            label="Unit usaha"
            htmlFor="master-approve-unit"
            required={approveRow?.type === "BRANCH"}
            hint={
              approveRow?.type === "PRODUCT"
                ? "Pilih Semua usaha untuk produk bersama lintas unit."
                : "Cabang wajib terikat ke satu unit usaha."
            }
            error={fields.businessUnitId}
          >
            <Select
              id="master-approve-unit"
              value={businessUnitId}
              onChange={(event) => setBusinessUnitId(event.target.value)}
              required={approveRow?.type === "BRANCH"}
            >
              {approveRow?.type === "PRODUCT" ? (
                <option value="">Semua usaha (produk bersama)</option>
              ) : (
                <option value="">Pilih unit usaha…</option>
              )}
              {businessUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                  {unit.isActive ? "" : " (nonaktif)"}
                </option>
              ))}
            </Select>
          </Field>

          {approveRow?.type === "PRODUCT" ? (
            <>
              <Field label="Kategori" htmlFor="master-approve-category" required>
                <Select
                  id="master-approve-category"
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  {PRODUCT_CATEGORIES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Harga jual resmi"
                htmlFor="master-approve-price"
                required
                error={fields.sellPrice}
              >
                <MoneyInput
                  id="master-approve-price"
                  value={sellPrice}
                  onValueChange={setSellPrice}
                />
              </Field>
              <Field
                label="HPP"
                htmlFor="master-approve-hpp"
                hint="Harga pokok per unit; boleh 0 bila belum diketahui."
                error={fields.hpp}
              >
                <MoneyInput
                  id="master-approve-hpp"
                  value={hpp}
                  onValueChange={setHpp}
                />
              </Field>
            </>
          ) : (
            <Field
              label="Alamat cabang"
              htmlFor="master-approve-address"
              optional
              error={fields.address}
            >
              <Input
                id="master-approve-address"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                maxLength={160}
                placeholder="mis. Jl. Melati No. 8"
              />
            </Field>
          )}

          <Field
            label="Catatan admin"
            htmlFor="master-approve-note"
            optional
            error={fields.note}
          >
            <Textarea
              id="master-approve-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={300}
              placeholder="mis. Harga resmi menyesuaikan biaya bahan"
              className="min-h-[72px]"
            />
          </Field>

          {error ? (
            <p role="alert" className="flex items-start gap-1.5 text-sm text-berry">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </p>
          ) : null}
        </div>
      </Modal>

      {/* Reject modal */}
      <Modal
        open={rejectRow !== null}
        onClose={() => {
          if (!saving) setRejectRow(null);
        }}
        title="Tolak pengajuan"
        description="Pengajuan akan ditandai ditolak dan tidak membuat data master baru. Alasan wajib diisi agar staff tahu apa yang perlu diperbaiki."
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setRejectRow(null)}
              disabled={saving !== null}
            >
              Batal
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              onClick={submitReject}
              loading={saving === "REJECTED"}
              disabled={saving !== null}
            >
              Tolak pengajuan
            </Button>
          </div>
        }
      >
        <Field
          label="Alasan penolakan"
          htmlFor="master-reject-note"
          required
          error={fields.note}
        >
          <Textarea
            id="master-reject-note"
            value={rejectNote}
            onChange={(event) => setRejectNote(event.target.value)}
            maxLength={300}
            placeholder="mis. Produk serupa sudah ada dengan harga lebih murah"
            className="min-h-[88px]"
            autoFocus
          />
        </Field>
        {error ? (
          <p role="alert" className="mt-2 flex items-start gap-1.5 text-sm text-berry">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </p>
        ) : null}
      </Modal>

      {/* Bulk decision modal */}
      <Modal
        open={bulkDecision !== null}
        onClose={() => {
          if (!bulkSaving) setBulkDecision(null);
        }}
        title={
          bulkDecision === "REJECTED"
            ? "Tolak pengajuan terpilih"
            : "Setujui pengajuan terpilih"
        }
        description={
          bulkDecision === "REJECTED"
            ? `${selectedCount} pengajuan akan ditolak dan tidak membuat data master baru. Alasan wajib diisi agar staff tahu apa yang perlu diperbaiki.`
            : `${selectedCount} pengajuan akan disetujui. Produk/cabang langsung dibuat sesuai data pengajuan; harga jual & HPP masih bisa dikoreksi setelahnya.`
        }
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setBulkDecision(null)}
              disabled={bulkSaving}
            >
              Batal
            </Button>
            <Button
              variant={bulkDecision === "REJECTED" ? "danger" : "primary"}
              className="flex-1"
              onClick={() => void submitBulk()}
              loading={bulkSaving}
              disabled={bulkSaving}
            >
              {bulkDecision === "REJECTED"
                ? "Tolak semua"
                : `Setujui ${selectedCount} pengajuan`}
            </Button>
          </div>
        }
      >
        <Field
          label={
            bulkDecision === "REJECTED" ? "Alasan penolakan" : "Catatan admin"
          }
          htmlFor="master-bulk-note"
          required={bulkDecision === "REJECTED"}
          optional={bulkDecision === "APPROVED"}
          error={bulkError ?? undefined}
        >
          <Textarea
            id="master-bulk-note"
            value={bulkNote}
            onChange={(event) => {
              setBulkNote(event.target.value);
              setBulkError(null);
            }}
            maxLength={200}
            placeholder={
              bulkDecision === "REJECTED"
                ? "mis. Produk serupa sudah ada dengan harga lebih murah"
                : "mis. Disetujui sesuai pengajuan staff"
            }
            className="min-h-[88px]"
            autoFocus
          />
        </Field>
      </Modal>
    </>
  );
}
