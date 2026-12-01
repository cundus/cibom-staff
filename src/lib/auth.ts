import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import { db } from "@/db";
import { users, type User } from "@/db/schema";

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

export const getCurrentUser = cache(async (): Promise<User | null> => {
  const session = await getSession();
  if (!session) return null;

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1);

  if (!user || !user.isActive) return null;
  if (user.sessionVersion !== session.version) return null;
  return user;
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireStaff() {
  const user = await requireUser();
  if (user.role !== "STAFF") redirect("/admin");
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/dashboard");
  return user;
}

export type ApiUser = Pick<
  User,
  "id" | "name" | "role" | "email" | "phone" | "username"
>;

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
  };
}
