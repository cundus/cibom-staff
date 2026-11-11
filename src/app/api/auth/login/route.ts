import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson } from "@/lib/api";
import { createSession, getCurrentUser } from "@/lib/auth";
import { loginSchema } from "@/lib/validation";
import { authenticate, homePathFor } from "@/services/auth";

export async function POST(request: Request) {
  const parsed = loginSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return apiError("Isi email/username dan password.", 400);
  }

  try {
    const user = await authenticate(parsed.data.identifier, parsed.data.password);
    await createSession(user.id, request);

    return NextResponse.json({
      user: { id: user.id, name: user.name, role: user.role },
      redirectTo: homePathFor(user.role),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ user: null }, { status: 401 });
  return NextResponse.json({
    user: { id: user.id, name: user.name, role: user.role },
  });
}
