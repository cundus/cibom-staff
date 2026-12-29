"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MapPin } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";

/** Jadikan lokasi sebuah absen sebagai titik cabang. */
export function BranchPointButton({
  attendanceId,
  branchName,
  label,
}: {
  attendanceId: string;
  branchName: string;
  label: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    const result = await apiRequest(
      `/api/admin/attendance/${attendanceId}/branch-point`,
      { method: "POST" },
    );
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setOpen(false);
    toast.success(`Titik ${branchName} tersimpan.`);
    router.refresh();
  }

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        className="min-h-11 sm:min-h-9"
        onClick={() => setOpen(true)}
      >
        <MapPin className="size-3.5" />
        {label}
      </Button>
      <Modal
        open={open}
        onClose={() => {
          if (!saving) setOpen(false);
        }}
        title={`Pakai lokasi ini untuk ${branchName}?`}
        description="Absen berikutnya diukur jaraknya dari titik ini. Cek petanya dulu."
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              disabled={saving}
              onClick={() => setOpen(false)}
            >
              Batal
            </Button>
            <Button
              className="flex-1"
              loading={saving}
              onClick={() => void save()}
            >
              Pakai lokasi ini
            </Button>
          </div>
        }
      >
        <p className="text-sm leading-relaxed text-muted-foreground">
          Jarak pada absen yang sudah tercatat tidak berubah.
        </p>
        {error ? (
          <p role="alert" className="mt-3 text-sm font-semibold text-berry">
            {error}
          </p>
        ) : null}
      </Modal>
    </>
  );
}
