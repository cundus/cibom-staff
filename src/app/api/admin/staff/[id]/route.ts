import { NextResponse } from "next/server";
import { and, eq, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { shifts, users } from "@/db/schema";
import {
  apiError,
  databaseError,
  isUniqueViolation,
  readJson,
} from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { normalizeEmail, normalizePhone } from "@/lib/normalize";
import { hashPassword } from "@/lib/password";
import { fieldErrorsFrom, isUuid, staffUpdateSchema } from "@/lib/validation";

async function findConflictingUser(
  username: string,
  email: string | undefined,
  phone: string | null,
  excludeId: string,
) {
  const conditions = [eq(sql`lower(${users.username})`, username)];
  if (email) {
    conditions.push(eq(sql`lower(${users.email})`, email));
  }
  if (phone) {
    conditions.push(eq(users.phone, phone));
  }

  const [match] = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      phone: users.phone,
    })
    .from(users)
    .where(and(or(...conditions), ne(users.id, excludeId)))
    .limit(1);

  return match ?? null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Akun staff tidak ditemukan.", 404);
  const parsed = staffUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Periksa data akun staff.",
        fields: fieldErrorsFrom(parsed.error),
      },
      { status: 400 },
    );
  }

  const email = parsed.data.email
    ? normalizeEmail(parsed.data.email)
    : undefined;
  const phone = parsed.data.phone ? normalizePhone(parsed.data.phone) : null;

  if (parsed.data.phone && !phone) {
    return apiError("Nomor HP tidak valid.", 400, {
      phone: "Gunakan nomor HP Indonesia yang valid, mis. 081234567890.",
    });
  }

  try {
    const [target] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    if (!target || target.role !== "STAFF") {
      return apiError("Akun staff tidak ditemukan.", 404);
    }

    if (!parsed.data.isActive) {
      const [openShift] = await db
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.staffId, id), eq(shifts.status, "OPEN")))
        .limit(1);

      if (openShift) {
        return apiError(
          "Staff masih memiliki shift berjalan. Minta staff menutup shift dulu sebelum akun dinonaktifkan.",
          409,
        );
      }
    }

    const username = parsed.data.username.toLowerCase();
    const conflict = await findConflictingUser(username, email, phone, id);
    if (conflict) {
      const field =
        conflict.username.toLowerCase() === username
          ? "username"
          : email && conflict.email?.toLowerCase() === email
            ? "email"
            : "phone";
      return apiError("Data akun sudah digunakan.", 409, {
        [field]:
          field === "username"
            ? "Username sudah dipakai."
            : field === "email"
              ? "Email sudah dipakai."
              : "Nomor HP sudah dipakai.",
      });
    }

    const [staff] = await db
      .update(users)
      .set({
        name: parsed.data.name,
        username,
        email: email ?? null,
        phone,
        isActive: parsed.data.isActive,
        updatedAt: new Date(),
        ...(parsed.data.password
          ? { passwordHash: await hashPassword(parsed.data.password) }
          : {}),
      })
      .where(eq(users.id, id))
      .returning({
        id: users.id,
        name: users.name,
        username: users.username,
        email: users.email,
        phone: users.phone,
        isActive: users.isActive,
        createdAt: users.createdAt,
      });

    return NextResponse.json({
      staff: { ...staff, createdAt: staff.createdAt.toISOString() },
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return apiError("Username, email, atau nomor HP sudah digunakan.", 409);
    }
    return databaseError(error);
  }
}
