import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { Logo } from "@/components/logo";
import { jakartaDateKey } from "@/lib/format";
import { EmployeeForm } from "./employee-form";

export const metadata: Metadata = {
  title: "Data Karyawan",
  robots: { index: false, follow: false },
};

// Batas tanggal mengikuti hari ini, jadi jangan dibekukan saat build.
export const dynamic = "force-dynamic";

export default function EmployeeFormPage() {
  return (
    <main className="min-h-dvh bg-canvas px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-xl">
        <Logo compact showTagline />
        <h1 className="mt-6 font-display text-[1.9rem] leading-tight font-extrabold tracking-[-0.03em] text-ink">
          Data karyawan CIBOM
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Diisi oleh semua karyawan, sekali saja. Siapkan KTP dan nomor
          rekening kamu.
        </p>
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-leaf-soft px-3.5 py-3 text-sm leading-relaxed text-[#2f6b4f]">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          Data ini hanya bisa dilihat owner di aplikasi, dan dipakai untuk
          keperluan kepegawaian CIBOM.
        </p>
        <EmployeeForm today={jakartaDateKey()} />
      </div>
    </main>
  );
}
