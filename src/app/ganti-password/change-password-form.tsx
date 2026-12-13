"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CircleAlert,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { LogoutButton } from "@/components/logout-button";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { apiRequest } from "@/lib/client-api";

type ChangePasswordResponse = {
  ok: true;
  redirectTo: string;
};

export function ChangePasswordForm({
  user,
}: {
  user: { name: string; username: string };
}) {
  const router = useRouter();
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFields({});

    const localFields: Record<string, string> = {};
    if (newPassword.length < 6) {
      localFields.newPassword = "Password minimal 6 karakter";
    } else if (newPassword === "123456") {
      localFields.newPassword =
        "Password baru tidak boleh sama dengan password awal (123456).";
    }
    if (confirmPassword !== newPassword) {
      localFields.confirmPassword = "Konfirmasi password tidak cocok.";
    }
    if (Object.keys(localFields).length > 0) {
      setFields(localFields);
      return;
    }

    setSaving(true);
    const result = await apiRequest<ChangePasswordResponse>(
      "/api/auth/change-password",
      {
        method: "POST",
        json: { newPassword, confirmPassword },
      },
    );
    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    toast.success("Password berhasil diubah.");
    router.replace(result.data.redirectTo);
    router.refresh();
  }

  return (
    <div className="w-full">
      <div className="card p-6 sm:p-7">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand-dark">
            <KeyRound className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-[1.6rem] leading-tight font-extrabold tracking-[-0.03em] text-ink">
              Amankan akunmu dulu
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Halo, <span className="font-semibold text-ink">{user.name}</span>{" "}
              <span className="text-muted-foreground">@{user.username}</span>
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-sun-soft px-3.5 py-3 text-xs leading-relaxed text-[#8a6107]">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          <span>
            Kamu masih memakai password awal{" "}
            <span className="font-bold">123456</span>. Ganti dengan password
            pribadi sebelum menggunakan aplikasi CIBOM.
          </span>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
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
            label="Password baru"
            htmlFor="new-password"
            required
            hint="Minimal 6 karakter dan tidak boleh 123456."
            error={fields.newPassword}
          >
            <div className="relative">
              <LockKeyhole className="pointer-events-none absolute top-1/2 left-3.5 size-[17px] -translate-y-1/2 text-[#ad9a8a]" />
              <Input
                id="new-password"
                name="newPassword"
                type={showNewPassword ? "text" : "password"}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder="Masukkan password baru"
                autoComplete="new-password"
                minLength={6}
                className="pr-12 pl-10"
                required
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((value) => !value)}
                className="absolute top-1/2 right-1 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink"
                aria-label={
                  showNewPassword
                    ? "Sembunyikan password baru"
                    : "Tampilkan password baru"
                }
              >
                {showNewPassword ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>
          </Field>

          <Field
            label="Konfirmasi password baru"
            htmlFor="confirm-password"
            required
            error={fields.confirmPassword}
          >
            <div className="relative">
              <LockKeyhole className="pointer-events-none absolute top-1/2 left-3.5 size-[17px] -translate-y-1/2 text-[#ad9a8a]" />
              <Input
                id="confirm-password"
                name="confirmPassword"
                type={showConfirmPassword ? "text" : "password"}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Ulangi password baru"
                autoComplete="new-password"
                minLength={6}
                className="pr-12 pl-10"
                required
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((value) => !value)}
                className="absolute top-1/2 right-1 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink"
                aria-label={
                  showConfirmPassword
                    ? "Sembunyikan konfirmasi password"
                    : "Tampilkan konfirmasi password"
                }
              >
                {showConfirmPassword ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>
          </Field>

          <Button
            type="submit"
            size="lg"
            className="mt-1 w-full"
            loading={saving}
            disabled={!newPassword || !confirmPassword}
          >
            {saving ? (
              "Menyimpan password..."
            ) : (
              <>
                <ShieldCheck className="size-4" />
                Simpan password baru
              </>
            )}
          </Button>
        </form>
      </div>

      <div className="mt-5 flex flex-col items-center gap-2">
        <p className="flex items-center gap-1.5 text-center text-xs text-[#a08c7b]">
          Ingin masuk dengan akun lain? Keluar dulu, lalu login kembali.
        </p>
        <LogoutButton className="px-3 py-2 text-muted-foreground hover:text-ink" />
      </div>
    </div>
  );
}
