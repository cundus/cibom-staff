import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Check, ReceiptText, TrendingUp } from "lucide-react";
import { Logo } from "@/components/logo";
import { getCurrentUser } from "@/lib/auth";
import { formatRupiah } from "@/lib/format";
import { homePathForRole } from "@/lib/permissions";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Masuk",
};

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect(
      user.mustChangePassword ? "/ganti-password" : homePathForRole(user.role),
    );
  }

  const showDemo =
    process.env.NODE_ENV !== "production" ||
    process.env.NEXT_PUBLIC_SHOW_DEMO === "true";

  return (
    <div className="min-h-dvh bg-canvas lg:grid lg:grid-cols-[1.08fr_1fr]">
      {/* Brand panel */}
      <section className="relative hidden overflow-hidden bg-espresso p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -top-32 -right-24 size-[420px] rounded-full bg-brand/25 blur-[90px]" />
          <div className="absolute -bottom-40 -left-24 size-[380px] rounded-full bg-sun/15 blur-[90px]" />
          <div className="dotted-light absolute inset-0 opacity-40" />
        </div>

        <div className="relative">
          <Logo variant="light" showTagline />
        </div>

        <div className="relative z-10 my-10 max-w-[520px]">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-semibold text-white/75 backdrop-blur-sm">
            <span className="size-1.5 rounded-full bg-sun" />
            Catatan gerobak, tanpa ribet
          </div>
          <h2 className="font-display text-[clamp(3.2rem,5.2vw,4.8rem)] leading-[0.92] font-extrabold tracking-[-0.045em] text-white">
            Jualan lancar,
            <br />
            catatan
            <br />
            <span className="relative inline-block text-sun">
              tetap rapi.
              <svg
                viewBox="0 0 240 14"
                preserveAspectRatio="none"
                className="absolute -bottom-1 left-0 h-2.5 w-full text-brand"
                aria-hidden="true"
              >
                <path
                  d="M2 10C52 3 122 2 238 6"
                  stroke="currentColor"
                  strokeWidth="5"
                  strokeLinecap="round"
                  fill="none"
                />
              </svg>
            </span>
          </h2>
          <p className="mt-6 max-w-[420px] text-[15px] leading-relaxed text-white/58">
            Buka shift, catat transaksi dalam hitungan detik, lalu tutup hari
            dengan ringkasan yang jelas. CIBOM bantu kamu fokus jualan.
          </p>

          <div className="mt-9 grid max-w-[450px] grid-cols-[1.08fr_1fr] gap-3">
            <div className="rounded-[22px] border border-white/10 bg-white/[0.075] p-4 backdrop-blur-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-white/50">
                  Omzet hari ini
                </span>
                <span className="grid size-7 place-items-center rounded-lg bg-leaf/25 text-[#8ce0b7]">
                  <TrendingUp className="size-3.5" />
                </span>
              </div>
              <p className="mt-2 font-display text-2xl font-bold tracking-tight text-white">
                {formatRupiah(428_000)}
              </p>
              <p className="mt-1 flex items-center gap-1 text-xs text-[#8ce0b7]">
                <span className="size-1 rounded-full bg-[#8ce0b7]" />
                +18% dari kemarin
              </p>
              <div className="mt-3 flex h-8 items-end gap-1">
                {[35, 52, 42, 68, 58, 83, 72].map((height, index) => (
                  <span
                    key={index}
                    className="flex-1 rounded-t-[3px] bg-gradient-to-t from-brand/35 to-sun"
                    style={{ height: `${height}%` }}
                  />
                ))}
              </div>
            </div>

            <div className="rotate-[2.5deg] rounded-[22px] border border-white/10 bg-[#fffaf2] p-4 text-ink shadow-[0_25px_60px_-24px_rgba(0,0,0,0.7)]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="grid size-7 place-items-center rounded-lg bg-brand-soft text-brand">
                    <ReceiptText className="size-3.5" />
                  </span>
                  <span className="text-xs font-bold">Shift Rina</span>
                </div>
                <span className="rounded-full bg-leaf-soft px-2 py-1 text-xs font-bold text-leaf">
                  AKTIF
                </span>
              </div>
              <div className="mt-3 space-y-2 border-t border-dashed border-[#e7d8c8] pt-3">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Cireng rujak × 2</span>
                  <span className="font-semibold">{formatRupiah(20_000)}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Es teh jumbo × 1</span>
                  <span className="font-semibold">{formatRupiah(5_000)}</span>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-dashed border-[#e7d8c8] pt-2.5">
                <span className="text-xs text-muted-foreground">Total</span>
                <span className="font-display text-base font-bold">
                  {formatRupiah(25_000)}
                </span>
              </div>
              <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-leaf-soft px-2 py-1.5 text-xs font-semibold text-leaf">
                <Check className="size-3" /> Transaksi tersimpan
              </div>
            </div>
          </div>
        </div>

        <div className="relative flex items-center justify-between border-t border-white/10 pt-5 text-xs text-white/35">
          <span>© 2026 CIBOM · Snack gerobak</span>
          <span className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-leaf" />
            Sistem penjualan aktif
          </span>
        </div>
      </section>

      {/* Form panel */}
      <section className="relative flex min-h-dvh flex-col px-5 py-7 sm:px-8 lg:px-12 lg:py-10 xl:px-20">
        <div className="flex items-center justify-between lg:hidden">
          <Logo compact showTagline />
          <span className="rounded-full border border-line bg-white px-2.5 py-1 text-xs font-semibold text-muted-foreground">
            Staff & admin
          </span>
        </div>

        <div className="flex flex-1 items-center justify-center py-8 lg:py-0">
          <LoginForm showDemo={showDemo} />
        </div>

        <div className="mt-auto hidden items-center justify-between text-xs text-[#a89787] lg:flex">
          <span>Butuh bantuan? Hubungi admin CIBOM.</span>
          <span className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-leaf" />
            Aman & terenkripsi
          </span>
        </div>
      </section>
    </div>
  );
}
