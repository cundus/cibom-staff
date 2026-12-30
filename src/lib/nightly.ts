import { after } from "next/server";
import { lastAutoClose } from "@/lib/jakarta-midnight";
import { sendAdminNotifications } from "@/lib/notify-admins";
import { nightlyNotifications, runNightlyCheck } from "@/services/nightly-check";

const RETRY_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

let nextCheckAt = 0;
let running: Promise<void> | null = null;

/** Jalankan pemeriksaan malam sekarang dan kabari admin sesudahnya. */
export async function runNightly() {
  const now = new Date();
  const result = await runNightlyCheck(now);
  nextCheckAt =
    result.failed > 0
      ? now.getTime() + RETRY_MS
      : lastAutoClose(now).getTime() + DAY_MS;
  after(() => sendAdminNotifications(() => nightlyNotifications(result)));
  return result;
}

/**
 * Pengaman bila penjadwal tidak jalan: permintaan pertama setelah jam 02.00
 * menjalankan pemeriksaan malam lebih dulu. Setelah itu setiap server diam
 * sampai jam 02.00 berikutnya. Kegagalan tidak pernah menahan pengguna.
 */
export async function ensureNightlyCheck() {
  if (Date.now() < nextCheckAt) return;
  running ??= runNightly()
    .then(() => undefined)
    .catch((error) => {
      nextCheckAt = Date.now() + RETRY_MS;
      console.error("[CIBOM pemeriksaan malam]", error);
    })
    .finally(() => {
      running = null;
    });
  await running;
}
