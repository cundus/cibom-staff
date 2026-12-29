"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Handshake,
  PencilLine,
  Plus,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import {
  HandoverEditor,
  HandoverItems,
  type HandoverBranchOption,
  type HandoverProductOption,
} from "@/components/handover-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { useLiveRefresh } from "@/components/use-live-refresh";
import { apiRequest } from "@/lib/client-api";
import { formatDate, formatTime } from "@/lib/format";
import type { HandoverRow } from "@/queries/handovers";

type Props = {
  handovers: HandoverRow[];
  branches: HandoverBranchOption[];
  products: HandoverProductOption[];
  recipients: { id: string; name: string }[];
  kitchenStock: Record<
    string,
    { qtyRemaining: number; oldestBatchDate: string }
  >;
  userId: string;
  /** Admin/owner menyetujui dari jauh dan mengoreksi alokasi. */
  canApproveForStaff: boolean;
};

type Dialog =
  | { kind: "create" }
  | { kind: "revise" | "dispute" | "cancel"; handover: HandoverRow };

function statusBadge(handover: HandoverRow) {
  if (
    handover.status === "CANCELLED" ||
    handover.allocationStatus === "CANCELLED"
  ) {
    return <Badge tone="neutral">Dibatalkan</Badge>;
  }
  if (handover.status === "PENDING") {
    if (handover.allocationId && !handover.needsKitchen) {
      return <Badge tone="neutral">Tidak dicek</Badge>;
    }
    if (handover.disputeNote) return <Badge tone="danger">Jumlah beda</Badge>;
    if (handover.allocationId) {
      return <Badge tone="danger">Shift sudah dibuka</Badge>;
    }
    return (
      <Badge tone="warning">
        {handover.writtenByRecipient ? "Perlu dicek" : "Menunggu staff"}
      </Badge>
    );
  }
  return handover.shiftId ? (
    <Badge tone="success">Dipakai jualan</Badge>
  ) : (
    <Badge tone="success">Jumlah sesuai</Badge>
  );
}

export function HandoverBoard({
  handovers,
  branches,
  products,
  recipients,
  kitchenStock,
  userId,
  canApproveForStaff,
}: Props) {
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [note, setNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  useLiveRefresh(dialog === null && busyId === null);

  const waitingKitchen = handovers.filter((row) => row.needsKitchen);
  const waitingStaff = handovers.filter(
    (row) => row.status === "PENDING" && !row.writtenByRecipient,
  );
  const done = handovers.filter(
    (row) => !waitingKitchen.includes(row) && !waitingStaff.includes(row),
  );

  async function run(
    handover: HandoverRow,
    action: "confirm" | "cancel" | "dispute",
    success: string,
  ) {
    setBusyId(handover.id);
    const result = await apiRequest(`/api/handovers/${handover.id}/${action}`, {
      method: "POST",
      json: { version: handover.version, note: note.trim() },
    });
    setBusyId(null);
    if (result.ok) {
      toast.success(success);
      setDialog(null);
    } else {
      toast.error(result.error);
    }
    router.refresh();
  }

  function openDialog(next: Dialog) {
    setNote("");
    setDialog(next);
  }

  function saved(message: string) {
    toast.success(message);
    setDialog(null);
    router.refresh();
  }

  function card(handover: HandoverRow) {
    const pending = handover.status === "PENDING";
    const inUse = handover.allocationId !== null;
    const canConfirm =
      pending &&
      (handover.writtenByRecipient
        ? handover.needsKitchen && handover.recipientId !== userId
        : canApproveForStaff && handover.writtenById !== userId);
    const canCancel = pending
      ? !inUse
      : handover.status === "CONFIRMED" &&
        handover.allocationStatus === "PENDING";
    const busy = busyId === handover.id;
    return (
      <article key={handover.id} className="card min-w-0 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-bold text-ink">
              {handover.branchName}
            </h3>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Dibawa {handover.recipientName}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Ditulis {handover.writtenByName ?? "akun lama"}
              {handover.confirmedByName
                ? `, disetujui ${handover.confirmedByName}`
                : ""}{" "}
              · {formatDate(handover.handoverDate)},{" "}
              {formatTime(handover.updatedAt)}
            </p>
          </div>
          {statusBadge(handover)}
        </div>
        <div className="mt-2">
          <HandoverItems items={handover.items} />
        </div>
        {handover.note ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Catatan: {handover.note}
          </p>
        ) : null}
        {handover.disputeNote ? (
          <p className="mt-2 rounded-xl border border-berry/15 bg-berry-soft px-3 py-2.5 text-sm text-berry">
            Kata dapur: {handover.disputeNote}
          </p>
        ) : null}
        {handover.allocationType === "RESTOCK" ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Barang tambahan di luar paket.
          </p>
        ) : null}
        {handover.needsKitchen && inUse && canApproveForStaff ? (
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            Bila jumlahnya salah, koreksi dulu di{" "}
            <Link
              href="/admin/alokasi-stok"
              className="font-semibold text-brand underline-offset-4 hover:underline"
            >
              Alokasi stok
            </Link>
            , lalu tekan Jumlah sesuai.
          </p>
        ) : null}
        {canConfirm || canCancel ? (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {canConfirm ? (
              <Button
                size="lg"
                className="col-span-2"
                loading={busy && dialog === null}
                disabled={busyId !== null}
                onClick={() => run(handover, "confirm", "Jumlah disetujui.")}
              >
                <CheckCircle2 className="size-4" />
                Jumlah sesuai
              </Button>
            ) : null}
            {pending && !inUse ? (
              <Button
                variant="secondary"
                disabled={busyId !== null}
                onClick={() => openDialog({ kind: "revise", handover })}
              >
                <PencilLine className="size-4" />
                Ubah jumlah
              </Button>
            ) : null}
            {pending && inUse && canConfirm ? (
              <Button
                variant="secondary"
                className="col-span-2"
                disabled={busyId !== null}
                onClick={() => openDialog({ kind: "dispute", handover })}
              >
                <TriangleAlert className="size-4" />
                Jumlahnya beda
              </Button>
            ) : null}
            {canCancel ? (
              <Button
                variant="ghost"
                className={pending ? undefined : "col-span-2"}
                disabled={busyId !== null}
                onClick={() => openDialog({ kind: "cancel", handover })}
              >
                Batalkan
              </Button>
            ) : null}
          </div>
        ) : null}
      </article>
    );
  }

  const sections = [
    {
      title: "Perlu dicek dapur",
      description: "Hitung bersama staff, lalu tekan Jumlah sesuai.",
      rows: waitingKitchen,
    },
    {
      title: "Menunggu staff",
      description: "Staff menekan Jumlah sesuai di HP-nya.",
      rows: waitingStaff,
    },
    { title: "Selesai", description: undefined, rows: done },
  ].filter((section) => section.rows.length > 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6 animate-fade-up">
      <PageHeader
        eyebrow="Dapur"
        title="Serah terima dagangan"
        description="Stok dapur berkurang setelah jumlahnya disetujui dapur dan staff."
        actions={
          <Button
            size="lg"
            className="w-full sm:w-auto"
            onClick={() => openDialog({ kind: "create" })}
          >
            <Plus className="size-4" />
            Catat barang keluar
          </Button>
        }
      />

      {sections.length === 0 ? (
        <EmptyState
          icon={<Handshake className="size-5" />}
          title="Belum ada serah terima hari ini"
          description="Catat di sini, atau minta staff mencatat dari layar Buka shift di HP-nya."
        />
      ) : null}
      {sections.map((section) => (
        <section key={section.title} className="space-y-3">
          <SectionHeader
            title={section.title}
            description={section.description}
          />
          <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
            {section.rows.map(card)}
          </div>
        </section>
      ))}

      <Modal
        open={dialog?.kind === "create" || dialog?.kind === "revise"}
        onClose={() => setDialog(null)}
        title={
          dialog?.kind === "revise" ? "Ubah jumlah" : "Catat barang keluar"
        }
        description="Setelah disimpan, staff yang membawa barang harus menyetujui jumlahnya."
        size="lg"
      >
        {dialog?.kind === "create" || dialog?.kind === "revise" ? (
          <HandoverEditor
            branches={branches}
            products={products}
            recipients={recipients}
            kitchenStock={kitchenStock}
            handover={dialog.kind === "revise" ? dialog.handover : undefined}
            submitLabel="Simpan"
            onSaved={() => saved("Tersimpan. Menunggu staff menyetujui.")}
          />
        ) : null}
      </Modal>

      <Modal
        open={dialog?.kind === "dispute"}
        onClose={() => setDialog(null)}
        title="Jumlahnya beda"
        description="Laporan ini dikirim ke admin. Jualan tetap berjalan."
        size="sm"
      >
        {dialog?.kind === "dispute" ? (
          <div className="space-y-4">
            <Field
              label="Barang apa dan berapa jumlah sebenarnya?"
              htmlFor="dispute-note"
              required
            >
              <Textarea
                id="dispute-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={300}
              />
            </Field>
            <Button
              size="lg"
              className="w-full"
              loading={busyId !== null}
              disabled={note.trim().length < 5}
              onClick={() =>
                run(dialog.handover, "dispute", "Laporan dikirim ke admin.")
              }
            >
              Kirim ke admin
            </Button>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={dialog?.kind === "cancel"}
        onClose={() => setDialog(null)}
        title="Batalkan serah terima?"
        description={
          dialog?.kind === "cancel" && dialog.handover.allocationId
            ? "Jumlah barangnya dikembalikan ke stok dapur."
            : "Catatan ini tidak jadi dipakai. Stok dapur belum berubah."
        }
        size="sm"
      >
        {dialog?.kind === "cancel" ? (
          <Button
            variant="danger"
            size="lg"
            className="w-full"
            loading={busyId !== null}
            onClick={() =>
              run(dialog.handover, "cancel", "Serah terima dibatalkan.")
            }
          >
            Ya, batalkan
          </Button>
        ) : null}
      </Modal>
    </div>
  );
}
