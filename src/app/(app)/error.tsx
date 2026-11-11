"use client";

import Link from "next/link";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[70dvh] items-center justify-center px-4">
      <div className="card w-full max-w-md p-6 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-berry-soft text-berry">
          <TriangleAlert className="size-6" />
        </span>
        <h1 className="mt-4 font-display text-2xl font-extrabold tracking-[-0.02em] text-ink">
          Ada kendala sebentar
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Data kamu tidak hilang. Coba muat ulang halaman ini, atau kembali ke
          beranda bila masih bermasalah.
        </p>
        {error.digest ? (
          <p className="mt-3 rounded-lg bg-[#f8f1e8] px-3 py-2 text-[10px] text-muted-foreground">
            Kode kendala: {error.digest}
          </p>
        ) : null}
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <Button onClick={reset} className="flex-1">
            <RotateCcw className="size-4" />
            Coba lagi
          </Button>
          <Link
            href="/dashboard"
            className="btn btn-secondary h-11 flex-1 px-4 text-sm"
          >
            Ke beranda
          </Link>
        </div>
      </div>
    </div>
  );
}
