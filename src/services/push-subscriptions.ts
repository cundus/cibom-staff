import { and, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { pushSubscriptions, users } from "@/db/schema";
import { hasPermission, type Permission, type Role } from "@/lib/permissions";
import type { pushSubscriptionSchema } from "@/lib/validation";
import { sendPush, type PushDevice, type PushPayload } from "@/lib/web-push";
import { getRolePermissionMap } from "@/queries/role-permissions";
import { ServiceError } from "./errors";

type SubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

/** Role yang menerima notifikasi penting untuk admin. */
const ADMIN_NOTIFIED_ROLES: Role[] = ["OWNER", "ADMIN"];

/** Role yang boleh mengaktifkan notifikasi di perangkat. */
const PUSH_ENABLED_ROLES: Role[] = [
  "OWNER",
  "ADMIN",
  "STAFF_PENJUALAN",
  "STAFF_PRODUKSI",
];

export function isAdminPushRole(role: Role) {
  return ADMIN_NOTIFIED_ROLES.includes(role);
}

export function canReceivePush(role: Role) {
  return PUSH_ENABLED_ROLES.includes(role);
}

/** Aktifkan notifikasi di perangkat ini untuk user yang sedang login. */
export async function savePushSubscription(
  userId: string,
  input: SubscriptionInput,
) {
  const [user] = await db
    .select({ role: users.role, sessionVersion: users.sessionVersion })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user || !canReceivePush(user.role)) {
    throw new ServiceError(
      "Notifikasi belum tersedia untuk peran akun ini.",
      403,
    );
  }
  const values = {
    userId,
    p256dh: input.keys.p256dh,
    auth: input.keys.auth,
    sessionVersion: user.sessionVersion,
    updatedAt: new Date(),
  };
  await db
    .insert(pushSubscriptions)
    .values({ endpoint: input.endpoint, ...values })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values });
}

/**
 * Hapus langganan satu perangkat. Sengaja tidak memeriksa pemiliknya: alamat
 * ini hanya diketahui perangkat itu sendiri, dan logout harus selalu berhasil.
 */
export async function deletePushSubscription(endpoint: string) {
  await db
    .delete(pushSubscriptions)
    .where(eq(pushSubscriptions.endpoint, endpoint));
}

/**
 * Cocokkan perangkat dengan user yang sedang login. `true` bila notifikasinya
 * memang milik user ini. Langganan milik akun sebelumnya di perangkat yang sama
 * dihapus agar tidak terbaca orang lain.
 */
export async function syncPushSubscription(
  user: { id: string; role: Role },
  input: SubscriptionInput,
): Promise<boolean> {
  const [existing] = await db
    .select({ userId: pushSubscriptions.userId })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.endpoint, input.endpoint))
    .limit(1);
  if (!existing) return false;
  if (existing.userId !== user.id || !canReceivePush(user.role)) {
    await deletePushSubscription(input.endpoint);
    return false;
  }
  await savePushSubscription(user.id, input);
  return true;
}

const deviceColumns = {
  id: pushSubscriptions.id,
  endpoint: pushSubscriptions.endpoint,
  p256dh: pushSubscriptions.p256dh,
  auth: pushSubscriptions.auth,
};

/** Kirim ke semua perangkat; yang sudah tidak berlaku langsung dihapus. */
async function sendToDevices(
  devices: (PushDevice & { id: string })[],
  payload: PushPayload,
  send: typeof sendPush,
) {
  const results = await Promise.all(
    devices.map((device) => send(device, payload)),
  );
  const goneIds = devices
    .filter((_, index) => results[index] === "gone")
    .map((device) => device.id);
  if (goneIds.length > 0) {
    await db
      .delete(pushSubscriptions)
      .where(inArray(pushSubscriptions.id, goneIds));
  }
  return results;
}

/**
 * Kirim ke semua owner dan admin aktif yang boleh membuka halaman tujuannya
 * (`permissions`) dan mengaktifkan notifikasi di perangkatnya.
 */
export async function pushToAdmins(
  payload: PushPayload,
  permissions: readonly Permission[],
  send: typeof sendPush = sendPush,
) {
  const permissionMap = await getRolePermissionMap();
  const roles = ADMIN_NOTIFIED_ROLES.filter((role) =>
    permissions.every((permission) =>
      hasPermission(role, permission, permissionMap[role]),
    ),
  );
  if (roles.length === 0) return;
  const devices = await db
    .select(deviceColumns)
    .from(pushSubscriptions)
    .innerJoin(users, eq(users.id, pushSubscriptions.userId))
    .where(
      and(
        inArray(users.role, roles),
        eq(users.isActive, true),
        eq(users.sessionVersion, pushSubscriptions.sessionVersion),
      ),
    );
  await sendToDevices(devices, payload, send);
}

/**
 * Kirim ke perangkat semua user yang dipilih, hanya yang akunnya masih aktif
 * dan sesinya sama dengan langganan perangkatnya.
 */
export async function pushToUsers(
  userIds: readonly string[],
  payload: PushPayload,
  send: typeof sendPush = sendPush,
) {
  const uniqueUserIds = [...new Set(userIds)];
  if (uniqueUserIds.length === 0) return;
  const devices = await db
    .select(deviceColumns)
    .from(pushSubscriptions)
    .innerJoin(users, eq(users.id, pushSubscriptions.userId))
    .where(
      and(
        inArray(users.id, uniqueUserIds),
        eq(users.isActive, true),
        eq(users.sessionVersion, pushSubscriptions.sessionVersion),
      ),
    );
  await sendToDevices(devices, payload, send);
}

/** Kirim notifikasi percobaan ke perangkat yang menekan tombol "Kirim tes". */
export async function sendTestPush(
  userId: string,
  endpoint: string,
  send: typeof sendPush = sendPush,
) {
  const devices = await db
    .select(deviceColumns)
    .from(pushSubscriptions)
    .where(
      and(
        eq(pushSubscriptions.endpoint, endpoint),
        eq(pushSubscriptions.userId, userId),
      ),
    );
  const [result = "gone"] = await sendToDevices(
    devices,
    {
      title: "Tes notifikasi CIBOM",
      body: "Berhasil. Notifikasi penting akan muncul seperti ini.",
      url: "/profil",
      tag: "tes",
    },
    send,
  );
  if (result === "gone") {
    throw new ServiceError(
      "Notifikasi di perangkat ini sudah tidak aktif. Aktifkan lagi.",
      410,
    );
  }
  if (result === "failed") {
    throw new ServiceError(
      "Layanan notifikasi sedang bermasalah. Coba lagi sebentar.",
      502,
    );
  }
}
