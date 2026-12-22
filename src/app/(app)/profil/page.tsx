import type { Metadata } from "next";
import Link from "next/link";
import {
  BadgeCheck,
  CalendarDays,
  ChevronRight,
  Cookie,
  Mail,
  Phone,
  ShieldCheck,
  Store,
  UserRound,
  UsersRound,
} from "lucide-react";
import { LogoutButton } from "@/components/logout-button";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { formatPhone } from "@/lib/normalize";
import { ROLE_LABELS, hasPermission } from "@/lib/permissions";
import { vapidKeys } from "@/lib/web-push";
import { canReceivePush } from "@/services/push-subscriptions";
import { PushNotificationCard } from "./push-notification-card";

export const metadata: Metadata = {
  title: "Profil",
};

export default async function ProfilePage() {
  const user = await requireUser();
  const isAdmin = hasPermission(
    user.role,
    "admin:dashboard",
    user.permissions,
  );

  return (
    <div className="mx-auto max-w-2xl space-y-5 animate-fade-up">
      <div>
        <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
          <UserRound className="size-3.5" />
          Akun CIBOM
        </div>
        <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
          Profil saya
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Informasi akun dan akses kamu ke aplikasi CIBOM.
        </p>
      </div>

      <section className="card overflow-hidden">
        <div className="relative bg-espresso px-5 pt-5 pb-5 text-white">
          <div className="pointer-events-none absolute inset-0">
            <div className="absolute -top-10 -right-8 size-44 rounded-full bg-brand/25 blur-3xl" />
            <div className="dotted-light absolute inset-0 opacity-20" />
          </div>

          <div className="relative flex items-center justify-between gap-3">
            <p className="text-xs font-bold tracking-[0.14em] text-white/35 uppercase">
              Profil akun
            </p>
            <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-1 text-xs font-semibold text-white/65">
              <BadgeCheck className="size-3.5 text-[#7ce2b0]" />
              Terverifikasi
            </span>
          </div>

          <div className="relative mt-5 flex items-center gap-3">
            <Avatar
              name={user.name}
              size="lg"
              tone="brand"
              className="size-16 shrink-0 rounded-2xl border-4 border-white/10 text-xl shadow-md"
            />
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-display text-xl leading-tight font-bold tracking-[-0.02em] text-white">
                {user.name}
              </h2>
              <p className="mt-1 truncate text-sm text-white/50">
                @{user.username}
              </p>
            </div>
            <Badge
              tone="dark"
              className={
                isAdmin
                  ? "shrink-0 border border-white/15 bg-white/10 text-white"
                  : "shrink-0 bg-brand text-white"
              }
            >
              {ROLE_LABELS[user.role]}
            </Badge>
          </div>

          <div className="relative mt-4 flex items-center gap-2 border-t border-white/10 pt-3">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-white/55">
              <span className="size-1.5 rounded-full bg-[#7ce2b0]" />
              Akun aktif
            </span>
            <span className="size-0.5 rounded-full bg-white/20" />
            <span className="text-xs text-white/35">
              {isAdmin ? "Akses penuh admin" : "Akses staff penjual"}
            </span>
          </div>
        </div>

        <div className="px-5 pt-5 pb-5">
          <div className="grid gap-2 sm:grid-cols-2">
            <InfoRow
              icon={<Mail className="size-4" />}
              label="Email"
              value={user.email ?? "Belum diisi"}
            />
            <InfoRow
              icon={<Phone className="size-4" />}
              label="Nomor HP"
              value={user.phone ? formatPhone(user.phone) : "Belum diisi"}
            />
            <InfoRow
              icon={<CalendarDays className="size-4" />}
              label="Bergabung"
              value={formatDate(user.createdAt)}
            />
            <InfoRow
              icon={<ShieldCheck className="size-4" />}
              label="Status akun"
              value={user.isActive ? "Aktif" : "Nonaktif"}
            />
          </div>
        </div>
      </section>

      {canReceivePush(user.role) ? (
        <PushNotificationCard publicKey={vapidKeys().publicKey} isAdmin={isAdmin} />
      ) : null}

      <section className="card p-4 sm:p-5">
        <h3 className="font-display text-base font-bold text-ink">
          Cara masuk
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Gunakan salah satu dari data berikut di halaman login.
        </p>
        <div className="mt-3 space-y-2">
          {[
            { label: "Username", value: user.username },
            { label: "Email", value: user.email ?? "—" },
            {
              label: "Nomor HP",
              value: user.phone ? formatPhone(user.phone) : "—",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between gap-3 rounded-xl border border-line bg-[#fffaf3] px-3 py-2.5"
            >
              <span className="text-xs font-semibold text-muted-foreground">
                {item.label}
              </span>
              <span className="truncate text-sm font-semibold text-ink">
                {item.value}
              </span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-[#a08c7b]">
          Lupa password atau perlu ubah data akun? Hubungi admin CIBOM. Staff
          tidak bisa mengubah data akun sendiri.
        </p>
      </section>

      <section className="card p-4 sm:p-5">
        <h3 className="font-display text-base font-bold text-ink">
          Akses cepat
        </h3>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {isAdmin ? (
            <>
              <QuickLink
                href="/admin/laporan"
                icon={<Store className="size-4" />}
                title="Laporan penjualan"
                description="Pantau omzet & shift"
              />
              <QuickLink
                href="/admin/staff"
                icon={<UsersRound className="size-4" />}
                title="Kelola staff"
                description="Akun & akses penjual"
              />
              <QuickLink
                href="/admin/produk"
                icon={<Cookie className="size-4" />}
                title="Master produk"
                description="Harga & ketersediaan"
              />
              <QuickLink
                href="/admin/cabang"
                icon={<Store className="size-4" />}
                title="Master cabang"
                description="Gerobak & lokasi"
              />
            </>
          ) : (
            <>
              <QuickLink
                href="/dashboard"
                icon={<Store className="size-4" />}
                title="Beranda"
                description="Mulai atau lanjut shift"
              />
              <QuickLink
                href="/riwayat"
                icon={<CalendarDays className="size-4" />}
                title="Riwayat shift"
                description="Ringkasan hari sebelumnya"
              />
            </>
          )}
        </div>
      </section>

      <div className="rounded-2xl border border-line bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-ink">Keluar dari akun</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Kamu perlu masuk kembali untuk membuka CIBOM.
            </p>
          </div>
          <LogoutButton className="min-h-11 border border-line bg-white px-3.5 py-2 text-sm text-berry hover:border-berry/20 hover:bg-berry-soft sm:min-h-9" />
        </div>
      </div>

      <p className="pb-2 text-center text-xs text-[#aa9684]">
        CIBOM · Catatan jualan gerobak · v1.0
      </p>
    </div>
  );
}

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-line bg-[#fffaf3] px-3 py-2.5">
      <span className="text-[#a38c78]">{icon}</span>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-0.5 truncate text-sm font-semibold text-ink">
          {value}
        </p>
      </div>
    </div>
  );
}

function QuickLink({
  href,
  icon,
  title,
  description,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-3 rounded-xl border border-line bg-white px-3 py-3 transition hover:border-[#d8c5b4] hover:bg-[#fffaf3]"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#f8f1e8] text-[#856e5a] transition group-hover:bg-brand-soft group-hover:text-brand-dark">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {description}
        </span>
      </span>
      <ChevronRight className="size-3.5 shrink-0 text-[#c5b3a2] transition group-hover:translate-x-0.5 group-hover:text-ink" />
    </Link>
  );
}
