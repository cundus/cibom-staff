import { apiRequest } from "@/lib/client-api";

/** Notifikasi HP di sisi browser. Semua fungsi hanya untuk Client Component. */

const SERVICE_WORKER = "/sw.js";
const API = "/api/push-subscriptions";

export function isPushSupported() {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** iPhone/iPad, termasuk iPad yang mengaku sebagai Mac. */
export function isAppleMobile() {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1)
  );
}

export async function getPushSubscription() {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function keyToBase64Url(key: ArrayBuffer | null | undefined) {
  if (!key) return "";
  return btoa(String.fromCharCode(...new Uint8Array(key)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** Daftarkan browser ke layanan push lalu simpan alamatnya di server. */
async function register(publicKey: string): Promise<string | null> {
  await navigator.serviceWorker.register(SERVICE_WORKER, {
    updateViaCache: "none",
  });
  const { pushManager } = await navigator.serviceWorker.ready;
  let subscription = await pushManager.getSubscription();
  if (
    subscription &&
    keyToBase64Url(subscription.options.applicationServerKey) !== publicKey
  ) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: publicKey,
  });
  const result = await apiRequest(API, { method: "POST", json: subscription });
  if (result.ok) return null;
  await subscription.unsubscribe();
  return result.error;
}

/** Aktifkan notifikasi; mengembalikan pesan kesalahan atau `null`. */
export async function enablePush(publicKey: string): Promise<string | null> {
  try {
    // iPhone hanya menampilkan pertanyaan izin tepat setelah tombol ditekan.
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      return "Izin notifikasi belum diberikan.";
    }
    return await register(publicKey);
  } catch {
    return "Notifikasi gagal diaktifkan di perangkat ini. Coba lagi.";
  }
}

/** Matikan notifikasi; mengembalikan pesan kesalahan atau `null`. */
export async function disablePush(): Promise<string | null> {
  const subscription = await getPushSubscription();
  if (!subscription) return null;
  const result = await apiRequest(API, {
    method: "DELETE",
    json: { endpoint: subscription.endpoint },
  });
  if (!result.ok) return result.error;
  await subscription.unsubscribe();
  return null;
}

/**
 * Cocokkan perangkat dengan akun yang sedang login dan laporkan apakah
 * notifikasinya aktif. Langganan sisa akun lain dilepas dari perangkat ini.
 */
export async function syncPush(): Promise<boolean> {
  const subscription = await getPushSubscription();
  if (!subscription) return false;
  const result = await apiRequest<{ active: boolean; publicKey: string }>(API, {
    method: "PATCH",
    json: subscription,
  });
  // Gangguan jaringan bukan alasan mematikan notifikasi.
  if (!result.ok) return true;
  if (!result.data.active) {
    await subscription.unsubscribe();
    return false;
  }
  const { publicKey } = result.data;
  const currentKey = keyToBase64Url(subscription.options.applicationServerKey);
  if (currentKey === publicKey) return true;
  return (await register(publicKey)) === null;
}

/** Keluar dari akun sekaligus menghentikan notifikasi di perangkat ini. */
export async function logoutDevice() {
  // Masalah di bagian notifikasi tidak boleh menghalangi logout.
  const subscription = await Promise.race([
    getPushSubscription().catch(() => null),
    new Promise<null>((resolve) => setTimeout(resolve, 2_000, null)),
  ]);
  await fetch("/api/auth/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: subscription?.endpoint }),
  });
  // Tidak ditunggu: server sudah berhenti mengirim ke perangkat ini.
  void subscription?.unsubscribe().catch(() => false);
}
