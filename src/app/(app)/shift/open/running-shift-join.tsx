"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/client-api";
import { formatDateTime } from "@/lib/format";
import type { RunningShift } from "@/queries/shifts";

/** Ajakan bergabung ke shift yang sudah dibuka teman di cabang yang sama. */
export function JoinShiftCard({ shift }: { shift: RunningShift }) {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join() {
    setJoining(true);
    setError(null);
    const result = await apiRequest(`/api/shifts/${shift.id}/join`, {
      method: "POST",
    });
    if (!result.ok) {
      setJoining(false);
      setError(result.error);
      router.refresh();
      return;
    }
    toast.success(`Kamu bergabung ke shift ${shift.branchName}.`);
    router.replace("/shift/absen");
    router.refresh();
  }

  return (
    <section className="mb-4 rounded-[22px] border border-leaf/25 bg-leaf-soft p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-leaf shadow-sm">
          <UsersRound className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold text-ink">
            Shift {shift.branchName} sedang berjalan
          </h2>
          <p className="mt-0.5 text-sm leading-relaxed text-[#4f7d67]">
            Dijalankan {shift.staffNames}, dibuka{" "}
            {formatDateTime(shift.openedAt)}. Stok dan kasnya dipakai bersama.
          </p>
        </div>
      </div>
      {error ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-berry">
          {error}
        </p>
      ) : null}
      <Button onClick={join} loading={joining} className="mt-3.5 h-12 w-full">
        <UsersRound className="size-4" />
        Gabung shift
      </Button>
    </section>
  );
}

/** Penjelasan saat cabang yang dipilih tidak bisa dibuka lagi. */
export function BranchBusyNotice({ shift }: { shift: RunningShift }) {
  return (
    <div
      role="alert"
      className="mt-3 flex items-start gap-2.5 rounded-xl border border-[#f0dca9] bg-sun-soft px-3.5 py-3 text-sm leading-relaxed text-[#81631b]"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      <span>
        Cabang ini sedang dijalankan {shift.staffNames} sejak{" "}
        {formatDateTime(shift.openedAt)}, jadi tidak bisa dibuka lagi.{" "}
        {shift.canJoin
          ? "Pakai tombol Gabung shift di atas."
          : "Minta admin mengizinkan kamu bergabung, atau menutupnya bila itu shift lama."}
      </span>
    </div>
  );
}
