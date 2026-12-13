"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  AtSign,
  CheckCircle2,
  CircleAlert,
  Info,
  Phone,
  Send,
  UserRound,
} from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { apiRequest } from "@/lib/client-api";
import { formatPhone } from "@/lib/normalize";

type RegisteredSummary = {
  name: string;
  email: string;
  phone: string;
};

type RegistrationResponse = {
  registration: RegisteredSummary & { id: string; status: string };
};

export function RegistrationForm() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<RegisteredSummary | null>(null);

  function registerAnother() {
    setName("");
    setPhone("");
    setEmail("");
    setFields({});
    setError(null);
    setSummary(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFields({});
    setLoading(true);

    const result = await apiRequest<RegistrationResponse>("/api/registrations", {
      method: "POST",
      json: {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
      },
    });

    setLoading(false);

    if (!result.ok) {
      setError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    const registration = result.data.registration;
    setSummary({
      name: registration.name,
      email: registration.email,
      phone: registration.phone,
    });
  }

  if (summary) {
    return (
      <div className="w-full max-w-[420px]">
        <div className="card p-6 text-center sm:p-7">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-leaf-soft text-leaf">
            <CheckCircle2 className="size-7" />
          </span>
          <h1 className="mt-4 font-display text-[1.7rem] leading-tight font-extrabold tracking-[-0.03em] text-ink">
            Pendaftaran terkirim
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Terima kasih,{" "}
            <span className="font-semibold text-ink">{summary.name}</span>. Data
            kamu sudah masuk ke antrian verifikasi Admin/Owner CIBOM.
          </p>

          <dl className="mt-5 space-y-2 rounded-2xl border border-line bg-[#fffaf3] p-3.5 text-left">
            <div className="flex items-start justify-between gap-3">
              <dt className="text-xs font-semibold text-muted-foreground">
                Nama lengkap
              </dt>
              <dd className="text-right text-xs font-semibold text-ink">
                {summary.name}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-xs font-semibold text-muted-foreground">
                Email
              </dt>
              <dd className="min-w-0 truncate text-right text-xs font-semibold text-ink">
                {summary.email}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-xs font-semibold text-muted-foreground">
                Nomor HP
              </dt>
              <dd className="text-right text-xs font-semibold text-ink">
                {formatPhone(summary.phone)}
              </dd>
            </div>
          </dl>

          <div className="mt-3 flex items-start gap-2.5 rounded-xl bg-sun-soft px-3.5 py-3 text-left text-xs leading-relaxed text-[#8a6107]">
            <Info className="mt-0.5 size-4 shrink-0" />
            <span>
              Tunggu verifikasi Admin/Owner. Password awal{" "}
              <span className="font-bold">123456</span> akan diberikan saat
              pendaftaran diverifikasi, dan wajib diganti saat login pertama.
            </span>
          </div>

          <Link
            href="/login"
            className={buttonClass({ size: "lg", className: "mt-5 w-full" })}
          >
            Ke halaman masuk
            <ArrowRight className="size-4" />
          </Link>
        </div>

        <button
          type="button"
          onClick={registerAnother}
          className="mx-auto mt-4 block text-xs font-semibold text-brand transition hover:text-brand-dark hover:underline"
        >
          Daftarkan karyawan lain
        </button>
      </div>
    );
  }

  return (
    <div className="w-full max-w-[420px]">
      <div className="mb-6">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted-foreground shadow-sm">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-leaf opacity-40" />
            <span className="relative inline-flex size-2 rounded-full bg-leaf" />
          </span>
          Pendaftaran karyawan baru
        </div>
        <h1 className="font-display text-[2.15rem] leading-[1.05] font-extrabold tracking-[-0.035em] text-ink">
          Daftar jadi karyawan
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Isi data diri kamu. Admin/Owner CIBOM akan memverifikasi sebelum akun
          bisa dipakai.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-berry/15 bg-berry-soft px-3.5 py-3 text-sm leading-relaxed text-berry"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <Field
          label="Nama lengkap"
          htmlFor="registration-name"
          required
          error={fields.name}
        >
          <div className="relative">
            <UserRound className="pointer-events-none absolute top-1/2 left-3.5 size-[17px] -translate-y-1/2 text-[#ad9a8a]" />
            <Input
              id="registration-name"
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="mis. Rina Kartika"
              autoComplete="name"
              maxLength={80}
              className="pl-10"
              required
              autoFocus
            />
          </div>
        </Field>

        <Field
          label="Nomor telepon"
          htmlFor="registration-phone"
          required
          hint="Nomor HP aktif, dipakai untuk login."
          error={fields.phone}
        >
          <div className="relative">
            <Phone className="pointer-events-none absolute top-1/2 left-3.5 size-[17px] -translate-y-1/2 text-[#ad9a8a]" />
            <Input
              id="registration-phone"
              name="phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="0812xxxxxxxx"
              inputMode="tel"
              autoComplete="tel"
              className="pl-10"
              required
            />
          </div>
        </Field>

        <Field
          label="Email"
          htmlFor="registration-email"
          required
          error={fields.email}
        >
          <div className="relative">
            <AtSign className="pointer-events-none absolute top-1/2 left-3.5 size-[17px] -translate-y-1/2 text-[#ad9a8a]" />
            <Input
              id="registration-email"
              name="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="nama@email.com"
              autoComplete="email"
              className="pl-10"
              required
            />
          </div>
        </Field>

        <Button
          type="submit"
          size="lg"
          className="mt-1 w-full"
          loading={loading}
          disabled={!name.trim() || !phone.trim() || !email.trim()}
        >
          {loading ? "Mengirim pendaftaran..." : "Kirim pendaftaran"}
          {loading ? null : <Send className="size-4" />}
        </Button>
      </form>

      <p className="mt-5 text-center text-sm text-muted-foreground">
        Sudah punya akun?{" "}
        <Link
          href="/login"
          className="font-semibold text-brand transition hover:text-brand-dark hover:underline"
        >
          Masuk di sini
        </Link>
      </p>

      <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-dashed border-[#dccbba] bg-[#fffaf3] px-3.5 py-3 text-xs leading-relaxed text-[#a08c7b]">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        Dengan mendaftar, kamu setuju data di atas dipakai Admin/Owner untuk
        membuat akun CIBOM.
      </div>
    </div>
  );
}
