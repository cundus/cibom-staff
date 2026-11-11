import Link from "next/link";
import { ArrowRight, Compass } from "lucide-react";
import { Logo } from "@/components/logo";
import { buttonClass } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex items-center justify-between px-5 py-5 sm:px-8">
        <Logo compact />
        <span className="rounded-full border border-line bg-white px-3 py-1.5 text-[10px] font-semibold text-muted-foreground">
          Halaman tidak ditemukan
        </span>
      </header>
      <main className="flex flex-1 items-center justify-center px-5 py-10">
        <div className="w-full max-w-md text-center">
          <div className="relative mx-auto grid size-24 place-items-center rounded-[28px] border border-[#f1d7c3] bg-[#fff1e5]">
            <Compass className="size-10 text-brand" strokeWidth={1.6} />
            <span className="absolute -right-2 -bottom-2 rounded-xl bg-espresso px-2 py-1 font-display text-sm font-bold text-white">
              404
            </span>
          </div>
          <h1 className="mt-6 font-display text-3xl font-extrabold tracking-[-0.03em] text-ink">
            Halaman tidak ketemu
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Tautan ini mungkin sudah pindah atau bukan bagian dari CIBOM. Yuk
            kembali ke halaman utama.
          </p>
          <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
            <Link
              href="/"
              className={buttonClass({ size: "lg", className: "w-full sm:w-auto" })}
            >
              Kembali ke CIBOM
              <ArrowRight className="size-4" />
            </Link>
            <Link
              href="/login"
              className={buttonClass({
                variant: "secondary",
                size: "lg",
                className: "w-full sm:w-auto",
              })}
            >
              Masuk ke akun
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
