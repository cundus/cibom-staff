import { NextResponse } from "next/server";
import { eq, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createSession, getCurrentUser } from "@/lib/auth";
import { apiError, databaseError, readJson } from "@/lib/api";
import { normalizeEmail, normalizePhone } from "@/lib/normalize";
import { verifyPassword } from "@/lib/password";
import { loginSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      return apiError("Isi email/username dan password.", 400);
    }

    const identifier = parsed.data.identifier.trim();
    const normalized = identifier.toLowerCase();
    const normalizedPhone = normalizePhone(identifier);
    const looksLikeEmail = identifier.includes("@");
    const normalizedEmail = looksLikeEmail
      ? normalizeEmail(identifier)
      : null;

    const conditions = [
      eq(sql`lower(${users.username})`, normalized),
    ];
    if (normalizedEmail) {
      conditions.push(eq(sql`lower(${users.email})`, normalizedEmail));
    }
    if (normalizedPhone) {
      conditions.push(eq(users.phone, normalizedPhone));
    }

    const [user] = await db
      .select()
      .from(users)
      .where(or(...conditions))
      .limit(1);

    if (!user) {
      return apiError("Akun tidak ditemukan. Periksa kembali data login.", 401);
    }

    if (!user.isActive) {
      return apiError(
        "Akun ini sedang dinonaktifkan. Hubungi admin CIBOM.",
        403,
      );
    }

    const passwordMatches = await verifyPassword(
      parsed.data.password,
      user.passwordHash,
    );

    if (!passwordMatches) {
      return apiError("Password yang kamu masukkan belum tepat.", 401);
    }

    await createSession(user.id, request);

    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
      },
      redirectTo: user.role === "ADMIN" ? "/admin" : "/dashboard",
    });
  } catch (error) {
    return databaseError(error);
  }
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ user: null }, { status: 401 });
  return NextResponse.json({
    user: { id: user.id, name: user.name, role: user.role },
  });
}
