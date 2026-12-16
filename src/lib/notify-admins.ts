import { after } from "next/server";
import type { ApiUser } from "@/lib/auth";
import { isPrivilegedRole } from "@/lib/permissions";
import type { AdminNotification } from "@/services/admin-notifications";
import { canReceivePush, pushToAdmins } from "@/services/push-subscriptions";

type Built = AdminNotification | null;

/**
 * Kabari owner/admin setelah respons terkirim ke staf. Dijalankan di luar
 * transaksi dan kegagalannya hanya dicatat, jadi tutup shift dan permintaan
 * tidak pernah gagal karena notifikasi. Perbuatan owner/admin sendiri tidak
 * dikabarkan.
 */
export function notifyAdmins(
  actor: Pick<ApiUser, "role">,
  build: () => Promise<Built | Built[]>,
) {
  if (canReceivePush(actor.role) || isPrivilegedRole(actor.role)) return;
  after(async () => {
    try {
      for (const notification of [await build()].flat()) {
        if (!notification) continue;
        const { permissions, ...payload } = notification;
        await pushToAdmins(payload, permissions);
      }
    } catch (error) {
      console.error("[CIBOM notifikasi]", error);
    }
  });
}
