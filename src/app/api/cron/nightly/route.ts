import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { apiError, withRouteErrors } from "@/lib/api";
import { runNightly } from "@/lib/nightly";

export const maxDuration = 60;

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Dipanggil penjadwal tiap jam 00.00 WIB (lihat `vercel.json`). */
export const GET = withRouteErrors(async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return apiError("CRON_SECRET belum diatur.", 503);
  const header = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(header), digest(`Bearer ${secret}`))) {
    return apiError("Tidak diizinkan.", 401);
  }
  const { closed, missingOut, failed } = await runNightly();
  return NextResponse.json({
    closed: closed.length,
    missingOut: missingOut.length,
    failed,
  });
});
