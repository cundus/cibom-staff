"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleAlert } from "lucide-react";
import { toast } from "sonner";
import {
  AttendanceCapture,
  sendAttendance,
  useAttendanceCapture,
} from "@/components/attendance-capture";
import { Button, buttonClass } from "@/components/ui/button";
import type { AttendanceKind } from "@/lib/attendance";
import { formatTime } from "@/lib/format";

export function AttendanceForm({
  shiftId,
  kind,
  branchName,
}: {
  shiftId: string;
  kind: AttendanceKind;
  branchName: string;
}) {
  const router = useRouter();
  const capture = useAttendanceCapture();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = kind === "IN" ? "masuk" : "pulang";
  const nextHref = kind === "IN" ? "/shift/pos" : "/dashboard";

  async function submit() {
    if (sending) return;
    setSending(true);
    setError(null);
    const result = await sendAttendance(shiftId, kind, await capture.collect());
    if (!result.ok) {
      setSending(false);
      setError(result.error);
      return;
    }
    toast.success(
      `Absen ${label} tersimpan jam ${formatTime(result.data.recordedAt)}.`,
    );
    router.replace(nextHref);
    router.refresh();
  }

  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-5 pb-10">
      <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
        Absen {label}
      </h1>
      <p className="mt-1.5 mb-5 text-sm leading-relaxed text-muted-foreground">
        Ambil foto dirimu di {branchName}, dengan gerobak terlihat. Lokasi HP
        ikut dicatat.
      </p>
      <section className="card space-y-4 p-4 sm:p-5">
        <AttendanceCapture capture={capture} />
        {error ? (
          <p
            role="alert"
            className="flex items-start gap-1.5 text-sm font-medium text-berry"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            {error}
          </p>
        ) : null}
        <Button
          className="h-12 w-full"
          disabled={!capture.ready}
          loading={sending}
          onClick={() => void submit()}
        >
          <CheckCircle2 className="size-4" />
          Kirim absen {label}
        </Button>
      </section>
      <Link
        href={nextHref}
        className={buttonClass({ variant: "ghost", className: "mt-3 w-full" })}
      >
        {kind === "IN" ? "Belum di cabang? Absen nanti" : "Nanti saja"}
      </Link>
    </div>
  );
}
