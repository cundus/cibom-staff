"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/format";
import { logoutDevice } from "@/lib/push-client";

export function LogoutButton({
  className,
  showLabel = true,
}: {
  className?: string;
  showLabel?: boolean;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleLogout() {
    setLoading(true);
    try {
      await logoutDevice();
      router.replace("/login");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={loading}
      aria-label="Keluar dari akun"
      title="Keluar dari akun"
      className={cn(
        "inline-flex items-center gap-2 rounded-xl text-sm font-semibold transition disabled:opacity-60",
        className,
      )}
    >
      {loading ? (
        <LoaderCircle className="size-4 animate-spin" />
      ) : (
        <LogOut className="size-4" />
      )}
      {showLabel ? <span>Keluar</span> : null}
    </button>
  );
}
