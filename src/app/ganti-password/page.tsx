import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { getCurrentUser } from "@/lib/auth";
import { homePathForRole } from "@/lib/permissions";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = {
  title: "Ganti Password",
};

export default async function ChangePasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.mustChangePassword) redirect(homePathForRole(user.role));

  return (
    <div className="min-h-dvh bg-canvas">
      <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col items-center px-5 py-8 sm:py-12">
        <Logo showTagline />

        <div className="mt-8 w-full">
          <ChangePasswordForm
            user={{ name: user.name, username: user.username }}
          />
        </div>

        <p className="mt-auto pt-8 text-center text-xs text-[#a08c7b]">
          © 2026 CIBOM · Keamanan akun
        </p>
      </div>
    </div>
  );
}
