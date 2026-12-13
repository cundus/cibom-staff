"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AtSign,
  CircleAlert,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  Store,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { homePathForRole, type Role } from "@/lib/permissions";

type LoginFormProps = {
  showDemo: boolean;
};

export function LoginForm({ showDemo }: LoginFormProps) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      const data = (await response.json()) as {
        error?: string;
        redirectTo?: string;
        user?: { role?: Role };
      };

      if (!response.ok) {
        setError(data.error ?? "Tidak bisa masuk. Coba lagi.");
        setLoading(false);
        return;
      }

      router.replace(
        data.redirectTo ??
          (data.user?.role ? homePathForRole(data.user.role) : "/dashboard"),
      );
      router.refresh();
    } catch {
      setError("Koneksi terputus. Periksa jaringan lalu coba lagi.");
      setLoading(false);
    }
  }

  function fillDemo(role: "admin" | "staff") {
    setIdentifier(role === "admin" ? "admin" : "rina");
    setPassword(role === "admin" ? "admin123" : "staff123");
    setError(null);
  }

  return (
    <div className="w-full max-w-[420px]">
      <div className="mb-7">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted-foreground shadow-sm">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-leaf opacity-40" />
            <span className="relative inline-flex size-2 rounded-full bg-leaf" />
          </span>
          Siap menerima pesanan
        </div>
        <h1 className="font-display text-[2.15rem] leading-[1.05] font-extrabold tracking-[-0.035em] text-ink">
          Masuk ke CIBOM
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Pakai email, nomor HP, atau username yang terdaftar.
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

        <div>
          <label htmlFor="identifier" className="field-label">
            Email / No. HP / Username
          </label>
          <div className="relative">
            <AtSign className="pointer-events-none absolute top-1/2 left-3.5 size-[17px] -translate-y-1/2 text-[#ad9a8a]" />
            <Input
              id="identifier"
              name="identifier"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              placeholder="mis. rina atau 0812xxxx"
              autoComplete="username"
              className="pl-10"
              required
              autoFocus
            />
          </div>
        </div>

        <div>
          <label htmlFor="password" className="field-label">
            Password
          </label>
          <div className="relative">
            <LockKeyhole className="pointer-events-none absolute top-1/2 left-3.5 size-[17px] -translate-y-1/2 text-[#ad9a8a]" />
            <Input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Masukkan password"
              autoComplete="current-password"
              className="pr-12 pl-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute top-1/2 right-1 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink"
              aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
            >
              {showPassword ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          size="lg"
          className="mt-1 w-full"
          loading={loading}
          disabled={!identifier || !password}
        >
          {loading ? "Memeriksa akun..." : "Masuk & mulai jualan"}
        </Button>
      </form>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-sm">
        <span className="text-muted-foreground">Karyawan baru?</span>
        <Link
          href="/daftar"
          className="inline-flex items-center gap-1 font-semibold text-brand transition hover:text-brand-dark hover:underline"
        >
          <UserPlus className="size-3.5" />
          Daftar mandiri di sini
        </Link>
      </div>

      {showDemo ? (
        <div className="mt-6 rounded-2xl border border-dashed border-[#dccbba] bg-[#fffaf3] p-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className="size-3.5 text-brand" />
            <p className="text-xs font-bold tracking-[0.08em] text-muted-foreground uppercase">
              Akun demo
            </p>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => fillDemo("staff")}
              className="group flex items-center gap-2.5 rounded-xl border border-line bg-white px-3 py-2.5 text-left transition hover:border-[#d4bfa9] hover:shadow-sm"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-dark">
                <Store className="size-4" />
              </span>
              <span>
                <span className="block text-sm leading-tight font-bold text-ink">
                  Staff
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  rina / staff123
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => fillDemo("admin")}
              className="group flex items-center gap-2.5 rounded-xl border border-line bg-white px-3 py-2.5 text-left transition hover:border-[#d4bfa9] hover:shadow-sm"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-espresso text-white">
                <ShieldCheck className="size-4" />
              </span>
              <span>
                <span className="block text-sm leading-tight font-bold text-ink">
                  Admin
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  admin / admin123
                </span>
              </span>
            </button>
          </div>
          <p className="mt-2.5 text-xs leading-relaxed text-[#a08c7b]">
            Klik salah satu kartu untuk mengisi form, lalu tekan Masuk.
          </p>
        </div>
      ) : null}

      <p className="mt-7 flex items-center justify-center gap-1.5 text-center text-xs text-[#a08c7b]">
        <ShieldCheck className="size-3.5" />
        Data penjualan hanya bisa diakses akun CIBOM.
      </p>
    </div>
  );
}

export function LoginLoading() {
  return (
    <div className="flex min-h-[420px] w-full max-w-[420px] items-center justify-center">
      <LoaderCircle className="size-6 animate-spin text-brand" />
    </div>
  );
}
