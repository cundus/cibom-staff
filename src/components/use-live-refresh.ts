"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Muat ulang data halaman secara berkala dan saat notifikasi masuk, dipakai
 * selama menunggu orang lain menekan tombol di HP-nya.
 */
export function useLiveRefresh(enabled: boolean, intervalMs = 10_000) {
  const router = useRouter();
  useEffect(() => {
    if (!enabled) return;
    function refresh() {
      if (document.visibilityState === "visible") router.refresh();
    }
    function handleMessage(event: MessageEvent) {
      const data = event.data as { type?: unknown } | null;
      if (data?.type === "push-received") refresh();
    }
    const timer = window.setInterval(refresh, intervalMs);
    document.addEventListener("visibilitychange", refresh);
    navigator.serviceWorker?.addEventListener("message", handleMessage);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      navigator.serviceWorker?.removeEventListener("message", handleMessage);
    };
  }, [enabled, intervalMs, router]);
}
