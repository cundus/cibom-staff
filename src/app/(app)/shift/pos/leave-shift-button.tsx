"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";

/** Untuk anggota yang pulang lebih dulu; shift tetap berjalan. */
export function LeaveShiftButton({
  shiftId,
  unsavedCount,
}: {
  shiftId: string;
  /** Pesanan di keranjang/ditunda pada HP ini yang belum dibayar. */
  unsavedCount: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    setLeaving(true);
    setError(null);
    const result = await apiRequest(`/api/shifts/${shiftId}/leave`, {
      method: "POST",
    });
    if (!result.ok) {
      setLeaving(false);
      setError(result.error);
      return;
    }
    toast.success("Kamu sudah keluar dari shift.");
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setOpen(true)}
        className="min-h-10"
      >
        <LogOut className="size-3.5" />
        Keluar shift
      </Button>
      <Modal
        open={open}
        onClose={() => {
          if (!leaving) setOpen(false);
        }}
        title="Keluar dari shift ini?"
        description="Shift tetap berjalan dan dilanjutkan temanmu."
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setOpen(false)}
              disabled={leaving}
            >
              Batal
            </Button>
            <Button className="flex-1" onClick={leave} loading={leaving}>
              Keluar shift
            </Button>
          </div>
        }
      >
        <p className="text-sm leading-relaxed text-muted-foreground">
          Penjualan dan pengeluaran yang sudah kamu catat tetap atas namamu, dan
          selisih kas shift ini tetap ditanggung bersama. Serahkan uang tunai
          yang kamu pegang ke laci dulu.
        </p>
        {unsavedCount > 0 ? (
          <p className="mt-3 rounded-xl bg-sun-soft px-3 py-2.5 text-sm text-[#81631b]">
            Masih ada {unsavedCount} pesanan yang belum dibayar di HP ini.
            Pesanan itu tidak akan tercatat.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-3 text-sm font-semibold text-berry">
            {error}
          </p>
        ) : null}
      </Modal>
    </>
  );
}
