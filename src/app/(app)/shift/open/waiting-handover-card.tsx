"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Hourglass, PencilLine } from "lucide-react";
import { toast } from "sonner";
import { HandoverItems } from "@/components/handover-editor";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/client-api";
import type { HandoverRow } from "@/queries/handovers";

/** Catatan serah terima staff yang jumlahnya belum disetujui kedua pihak. */
export function WaitingHandoverCard({
  handover,
  onEdit,
}: {
  handover: HandoverRow;
  onEdit: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"confirm" | "cancel" | null>(null);
  const mine = handover.writtenByRecipient;

  async function run(action: "confirm" | "cancel") {
    setBusy(action);
    const result = await apiRequest(`/api/handovers/${handover.id}/${action}`, {
      method: "POST",
      json: { version: handover.version },
    });
    setBusy(null);
    if (!result.ok) toast.error(result.error);
    else if (action === "confirm") toast.success("Jumlah disetujui.");
    router.refresh();
  }

  return (
    <section className="card p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sun-soft text-[#8a6107]">
          {mine ? (
            <Hourglass className="size-5" />
          ) : (
            <CheckCircle2 className="size-5" />
          )}
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold text-ink">
            {mine ? "Menunggu dapur mengecek" : "Hitung barangmu"}
          </h2>
          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
            {mine
              ? "Minta orang dapur menekan Jumlah sesuai di HP-nya. Layar ini berubah sendiri setelah disetujui."
              : `${handover.writtenByName ?? "Dapur"} menulis jumlah ini. Tekan Jumlah sesuai bila sama dengan yang kamu bawa.`}
          </p>
        </div>
      </div>
      <p className="mt-4 text-sm font-bold text-ink">{handover.branchName}</p>
      <HandoverItems items={handover.items} />
      {handover.note ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Catatan: {handover.note}
        </p>
      ) : null}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {mine ? null : (
          <Button
            size="lg"
            className="sm:col-span-2"
            loading={busy === "confirm"}
            disabled={busy !== null}
            onClick={() => run("confirm")}
          >
            <CheckCircle2 className="size-4" />
            Jumlah sesuai
          </Button>
        )}
        <Button variant="secondary" disabled={busy !== null} onClick={onEdit}>
          <PencilLine className="size-4" />
          Ubah jumlah
        </Button>
        <Button
          variant="ghost"
          loading={busy === "cancel"}
          disabled={busy !== null}
          onClick={() => run("cancel")}
        >
          Batalkan catatan
        </Button>
      </div>
    </section>
  );
}
