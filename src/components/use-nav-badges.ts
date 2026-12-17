"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/client-api";

const REFRESH_MS = 60_000;

/**
 * Angka merah menu yang diperbarui sendiri selama aplikasi terbuka: tiap menit,
 * saat aplikasi dibuka kembali, dan saat notifikasi masuk. Angka dari server
 * (`initial`) tetap menang bila halaman baru saja dimuat ulang.
 */
export function useNavBadges(
  initial: Record<string, number> | undefined,
  enabled: boolean,
) {
  const [latest, setLatest] = useState({ initial, badges: initial });

  useEffect(() => {
    if (!enabled) return;

    async function refresh() {
      if (document.visibilityState !== "visible") return;
      const result = await apiRequest<{ badges: Record<string, number> }>(
        "/api/nav-badges",
      );
      if (active && result.ok) {
        setLatest({ initial, badges: result.data.badges });
      }
    }
    function handleMessage(event: MessageEvent) {
      const data = event.data as unknown;
      if (
        data === "refresh-badges" ||
        (typeof data === "object" &&
          data !== null &&
          (data as { type?: unknown }).type === "push-received")
      ) {
        void refresh();
      }
    }

    let active = true;
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    navigator.serviceWorker?.addEventListener("message", handleMessage);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      navigator.serviceWorker?.removeEventListener("message", handleMessage);
    };
  }, [initial, enabled]);

  return latest.initial === initial ? latest.badges : initial;
}
