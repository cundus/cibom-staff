import type { Metadata } from "next";
import { ClipboardCheck, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/logo";
import { RegistrationForm } from "./registration-form";

export const metadata: Metadata = {
  title: "Pendaftaran Karyawan",
};

const STEPS = [
  {
    title: "Isi data singkat",
    description: "Cukup nama lengkap, nomor HP aktif, dan email.",
  },
  {
    title: "Tunggu verifikasi",
    description: "Admin atau Owner CIBOM memeriksa pendaftaran kamu.",
  },
  {
    title: "Masuk & mulai shift",
    description: "Password awal diberikan saat verifikasi, lalu wajib diganti.",
  },
];

export default function DaftarPage() {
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
            Rekrutmen tim CIBOM
          </div>
          <h2 className="font-display text-[clamp(3.2rem,5.2vw,4.8rem)] leading-[0.92] font-extrabold tracking-[-0.045em] text-white">
            Gabung
            <br />
            tim
            <br />
            <span className="relative inline-block text-sun">
              CIBOM.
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
            Daftar mandiri dari mana saja. Setelah diverifikasi Admin/Owner,
            akun kamu siap dipakai untuk membuka shift dan mencatat penjualan.
          </p>

          <div className="mt-9 space-y-2.5">
            {STEPS.map((step, index) => (
              <div
                key={step.title}
                className="flex items-start gap-3 rounded-[18px] border border-white/10 bg-white/[0.075] px-4 py-3 backdrop-blur-sm"
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-sun/20 text-xs font-bold text-sun">
                  {index + 1}
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">
                    {step.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-white/50">
                    {step.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative flex items-center justify-between border-t border-white/10 pt-5 text-xs text-white/35">
          <span>© 2026 CIBOM · Snack gerobak</span>
          <span className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-leaf" />
            Pendaftaran terbuka
          </span>
        </div>
      </section>

      {/* Form panel */}
      <section className="relative flex min-h-dvh flex-col px-5 py-7 sm:px-8 lg:px-12 lg:py-10 xl:px-20">
        <div className="flex items-center justify-between lg:hidden">
          <Logo compact showTagline />
          <span className="rounded-full border border-line bg-white px-2.5 py-1 text-xs font-semibold text-muted-foreground">
            Pendaftaran karyawan
          </span>
        </div>

        <div className="flex flex-1 items-center justify-center py-8 lg:py-0">
          <RegistrationForm />
        </div>

        <div className="mt-auto hidden items-center justify-between text-xs text-[#a89787] lg:flex">
          <span className="flex items-center gap-1.5">
            <ClipboardCheck className="size-3.5" />
            Pendaftaran diverifikasi manual oleh Admin/Owner.
          </span>
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="size-3.5" />
            Data hanya dipakai untuk akun CIBOM.
          </span>
        </div>
      </section>
    </div>
  );
}
