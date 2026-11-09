import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { branches } from "@/db/schema";
import {
  apiError,
  databaseError,
  isUniqueViolation,
  readJson,
} from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { branchSchema } from "@/lib/validation";

export async function POST(request: Request) {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);

  try {
    const parsed = branchSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Periksa nama dan alamat cabang.",
          fields: parsed.error.issues.reduce<Record<string, string>>(
            (fields, issue) => {
              const key = issue.path.join(".") || "form";
              if (!fields[key]) fields[key] = issue.message;
              return fields;
            },
            {},
          ),
        },
        { status: 400 },
      );
    }

    const [branch] = await db
      .insert(branches)
      .values({
        name: parsed.data.name,
        address: parsed.data.address || null,
        createdById: user.id,
      })
      .returning({
        id: branches.id,
        name: branches.name,
        address: branches.address,
      });

    return NextResponse.json({ branch }, { status: 201 });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return apiError("Nama cabang sudah terdaftar.", 409);
    }
    return databaseError(error);
  }
}

export async function GET() {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);

  const rows = await db
    .select({
      id: branches.id,
      name: branches.name,
      address: branches.address,
    })
    .from(branches)
    .where(eq(branches.isActive, true))
    .orderBy(branches.name);

  return NextResponse.json({ branches: rows });
}
