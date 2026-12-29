import { cache } from "react";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import { db } from "@/db";
import { users, type User } from "@/db/schema";
import {
  getCachedAuthUser,
  setCachedAuthUser,
  type CachedSessionUser,
} from "@/lib/auth-cache";
import { ensureNightlyCheck } from "@/lib/nightly";
import {
  hasAnyPermission,
  hasPermission,
  homePathForRole,
  type Permission,
} from "@/lib/permissions";
import { getPermissionsForRole } from "@/queries/role-permissions";

const COOKIE_NAME = "cibom_session";
const SESSION_DURATION_DAYS = 7;

function getSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters");
  }
  return new TextEncoder().encode(secret);
}

/**
 * Buat cookie sesi. `ver` menyimpan `users.session_version` saat login; token
 * otomatis tidak berlaku begitu versi di database dinaikkan (reset password,
 * akun dinonaktifkan, atau admin mengeluarkan dari semua perangkat).
 */
export async function createSession(
  user: Pick<User, "id" | "sessionVersion">,
  request?: Request,
) {
  const expiresAt = new Date(
    Date.now() + SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000,
  );
  const token = await new SignJWT({ sub: user.id, ver: user.sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(getSecret());

  // Production selalu Secure. Header proxy hanya dipakai di development,
  // karena nilainya bisa dikirim sendiri oleh klien.
  const secureCookie =
    process.env.NODE_ENV === "production" ||
    (request
      ? request.headers.get("x-forwarded-proto") === "https" ||
        new URL(request.url).protocol === "https:"
      : false);

  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: secureCookie,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function deleteSession() {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
}

export const getSession = cache(async () => {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getSecret(), {
      algorithms: ["HS256"],
    });
    // Token lama tanpa `ver` ditolak, jadi semua user login ulang sekali.
    if (!payload.sub || typeof payload.ver !== "number") return null;
    return { userId: payload.sub, version: payload.ver };
  } catch {
    return null;
  }
});

/** User sesi beserta permission efektif dari database (bukan hanya bawaan). */
export type AuthUser = Omit<User, "passwordHash"> & {
  permissions: readonly Permission[];
};

const sessionUserColumns = {
  id: users.id,
  name: users.name,
  username: users.username,
  email: users.email,
  phone: users.phone,
  role: users.role,
  isActive: users.isActive,
  mustChangePassword: users.mustChangePassword,
  sessionVersion: users.sessionVersion,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  const session = await getSession();
  if (!session) return null;
  await ensureNightlyCheck();

  let user: CachedSessionUser | undefined = getCachedAuthUser(session.userId);
  if (!user) {
    const [row] = await db
      .select(sessionUserColumns)
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    if (row) {
      user = row;
      setCachedAuthUser(row);
    }
  }

  if (!user || !user.isActive) return null;
  if (user.sessionVersion !== session.version) return null;

  const permissions = await getPermissionsForRole(user.role);
  return { ...user, permissions };
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/**
 * Pastikan user login memiliki `permission`. Bila tidak, arahkan ke halaman
 * awal role-nya agar tidak terjadi redirect loop (mis. staff produksi yang
 * membuka `/dashboard`).
 */
export async function requirePermission(permission: Permission) {
  const user = await requireUser();
  if (!hasPermission(user.role, permission, user.permissions)) {
    redirect(homePathForRole(user.role));
  }
  return user;
}

/** Seperti {@link requirePermission}, tetapi wajib memiliki semua permission. */
export async function requirePermissions(permissions: readonly Permission[]) {
  const user = await requireUser();
  const allowed = permissions.every((permission) =>
    hasPermission(user.role, permission, user.permissions),
  );
  if (!allowed) redirect(homePathForRole(user.role));
  return user;
}

/** Seperti {@link requirePermission}, tetapi cukup salah satu permission. */
export async function requireAnyPermission(
  permissions: readonly Permission[],
) {
  const user = await requireUser();
  if (!hasAnyPermission(user.role, permissions, user.permissions)) {
    redirect(homePathForRole(user.role));
  }
  return user;
}

/**
 * Khusus owner. Sengaja memeriksa role, bukan permission, supaya aksesnya
 * tidak bisa dibagikan ke role lain lewat halaman Hak akses.
 */
export async function requireOwner() {
  const user = await requireUser();
  if (user.role !== "OWNER") redirect(homePathForRole(user.role));
  return user;
}

/** Alias lama: halaman operasional shift memakai permission `shift:operate`. */
export async function requireStaff() {
  return requirePermission("shift:operate");
}

/** Alias lama: dashboard admin memakai permission `admin:dashboard`. */
export async function requireAdmin() {
  return requirePermission("admin:dashboard");
}

export type ApiUser = Pick<
  User,
  | "id"
  | "name"
  | "role"
  | "email"
  | "phone"
  | "username"
  | "mustChangePassword"
> & { permissions: readonly Permission[] };

export async function getApiUser(): Promise<ApiUser | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    email: user.email,
    phone: user.phone,
    username: user.username,
    mustChangePassword: user.mustChangePassword,
    permissions: user.permissions,
  };
}

export type ApiAuthResult =
  | { user: ApiUser; error: null }
  | { user: null; error: NextResponse };

function unauthorized(message: string, status: 401 | 403) {
  return NextResponse.json({ error: message }, { status });
}

/** User wajib ganti password dulu sebelum mengakses API lain. */
export function mustChangePasswordResponse() {
  return NextResponse.json(
    {
      error: "Anda harus mengganti password terlebih dahulu.",
      code: "MUST_CHANGE_PASSWORD",
    },
    { status: 403 },
  );
}

/**
 * Guard API berbasis permission: `401` bila belum login, `403` bila role tidak
 * memiliki permission. Pemakaian:
 *
 * ```ts
 * const auth = await requireApiPermission("finance:view");
 * if (auth.error) return auth.error;
 * const { user } = auth;
 * ```
 */
export async function requireApiPermission(
  permission: Permission,
): Promise<ApiAuthResult> {
  const user = await getApiUser();
  if (!user) {
    return {
      user: null,
      error: unauthorized("Sesi berakhir. Silakan masuk kembali.", 401),
    };
  }
  if (user.mustChangePassword) {
    return { user: null, error: mustChangePasswordResponse() };
  }
  if (!hasPermission(user.role, permission, user.permissions)) {
    return {
      user: null,
      error: unauthorized("Anda tidak memiliki izin untuk aksi ini.", 403),
    };
  }
  return { user, error: null };
}

/**
 * Guard API yang hanya mensyaratkan sesi login aktif (tanpa permission
 * tambahan). Cocok untuk endpoint seperti unggah foto bukti yang boleh dipakai
 * semua staff operasional maupun admin.
 */
export async function requireApiUser(): Promise<ApiAuthResult> {
  const user = await getApiUser();
  if (!user) {
    return {
      user: null,
      error: unauthorized("Sesi berakhir. Silakan masuk kembali.", 401),
    };
  }
  if (user.mustChangePassword) {
    return { user: null, error: mustChangePasswordResponse() };
  }
  return { user, error: null };
}

/** Guard API khusus owner; lihat {@link requireOwner}. */
export async function requireApiOwner(): Promise<ApiAuthResult> {
  const auth = await requireApiUser();
  if (auth.error) return auth;
  if (auth.user.role !== "OWNER") {
    return {
      user: null,
      error: unauthorized("Hanya owner yang boleh membuka data ini.", 403),
    };
  }
  return auth;
}

/** Seperti {@link requireApiPermission}, tetapi wajib semua permission. */
export async function requireApiPermissions(
  permissions: readonly Permission[],
): Promise<ApiAuthResult> {
  const user = await getApiUser();
  if (!user) {
    return {
      user: null,
      error: unauthorized("Sesi berakhir. Silakan masuk kembali.", 401),
    };
  }
  if (user.mustChangePassword) {
    return { user: null, error: mustChangePasswordResponse() };
  }
  const allowed = permissions.every((permission) =>
    hasPermission(user.role, permission, user.permissions),
  );
  if (!allowed) {
    return {
      user: null,
      error: unauthorized("Anda tidak memiliki izin untuk aksi ini.", 403),
    };
  }
  return { user, error: null };
}

/** Seperti {@link requireApiPermission}, tetapi cukup salah satu permission. */
export async function requireApiAnyPermission(
  permissions: readonly Permission[],
): Promise<ApiAuthResult> {
  const user = await getApiUser();
  if (!user) {
    return {
      user: null,
      error: unauthorized("Sesi berakhir. Silakan masuk kembali.", 401),
    };
  }
  if (user.mustChangePassword) {
    return { user: null, error: mustChangePasswordResponse() };
  }
  if (!hasAnyPermission(user.role, permissions, user.permissions)) {
    return {
      user: null,
      error: unauthorized("Anda tidak memiliki izin untuk aksi ini.", 403),
    };
  }
  return { user, error: null };
}
