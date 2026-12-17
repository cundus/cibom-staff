// Service worker CIBOM: hanya menampilkan notifikasi, tidak menyimpan cache.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    // Isi rusak: tetap tampilkan notifikasi umum karena browser mewajibkannya.
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || "CIBOM", {
        body: data.body || "Ada permintaan baru. Buka aplikasi.",
        icon: "/icons/icon-192.png",
        badge: "/icons/badge-96.png",
        tag: data.tag,
        ...(data.tag ? { renotify: true } : {}),
        silent: false,
        vibrate: [200, 100, 200],
        data: { url: data.url || "/" },
      }),
      // Aplikasi yang sedang terbuka langsung memperbarui angka merahnya
      // dan memutar suara notifikasi.
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((windows) => {
          for (const client of windows) {
            client.postMessage({
              type: "push-received",
              title: data.title || "CIBOM",
              body: data.body || "Ada permintaan baru. Buka aplikasi.",
              url: data.url || "/",
            });
          }
        }),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(
    event.notification.data?.url || "/",
    self.location.origin,
  );
  if (url.origin !== self.location.origin) return;
  // Selalu buka jendela baru agar isian di halaman yang terbuka tidak hilang.
  event.waitUntil(self.clients.openWindow(url.href));
});
