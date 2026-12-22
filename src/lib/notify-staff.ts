import { after } from "next/server";
import type { StaffNotification } from "@/services/staff-notifications";
import { pushToUsers } from "@/services/push-subscriptions";

/**
 * Kabari staf yang sedang menjaga shift setelah respons terkirim. Dijalankan
 * di luar transaksi dan kegagalannya hanya dicatat, jadi kiriman restock tidak
 * pernah gagal karena notifikasi.
 */
export function notifyStaff(build: () => Promise<StaffNotification | null>) {
  after(async () => {
    try {
      const notification = await build();
      if (!notification) return;
      const { userIds, ...payload } = notification;
      await pushToUsers(userIds, payload);
    } catch (error) {
      console.error("[CIBOM notifikasi]", error);
    }
  });
}
