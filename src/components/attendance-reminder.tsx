import Link from "next/link";
import { Camera } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/format";
import { getPendingAttendance } from "@/queries/attendance";

/** Pengingat absen yang belum diisi. Tidak menahan pekerjaan apa pun. */
export async function AttendanceReminder({
  staffId,
  className,
}: {
  staffId: string;
  className?: string;
}) {
  const pending = await getPendingAttendance(staffId);
  if (!pending) return null;
  const label = pending.kind === "IN" ? "masuk" : "pulang";
  return (
    <section
      className={cn(
        "flex flex-col gap-3 rounded-2xl border border-sun/40 bg-sun-soft px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div>
        <p className="text-sm font-bold text-ink">
          Kamu belum absen {label}
        </p>
        <p className="mt-0.5 text-sm leading-relaxed text-[#81631b]">
          Ambil foto di {pending.branchName}.
        </p>
      </div>
      <Link
        href="/shift/absen"
        className={buttonClass({ className: "w-full shrink-0 sm:w-auto" })}
      >
        <Camera className="size-4" />
        Absen {label}
      </Link>
    </section>
  );
}
