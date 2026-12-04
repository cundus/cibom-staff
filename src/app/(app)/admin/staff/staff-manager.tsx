"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CircleAlert,
  CirclePlus,
  KeyRound,
  Pencil,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import { cn, formatDate, formatRupiah } from "@/lib/format";
import { formatPhone } from "@/lib/normalize";
import {
  ROLE_LABELS,
  USER_ROLES,
  type Role,
} from "@/lib/permissions";
import type { StaffMember } from "@/queries";

type StaffFormState = {
  name: string;
  username: string;
  email: string;
  phone: string;
  password: string;
  isActive: boolean;
  role: Role;
};

type StaffResponse = {
  staff: {
    id: string;
    name: string;
    username: string;
    email: string | null;
    phone: string | null;
    isActive: boolean;
    role: Role;
    createdAt: string;
  };
};

const ROLE_TONE = {
  STAFF_PENJUALAN: "neutral",
  STAFF_PRODUKSI: "brand",
  ADMIN: "warning",
  OWNER: "success",
  DEVELOPER: "dark",
} as const;

function blankForm(role: Role): StaffFormState {
  return {
    name: "",
    username: "",
    email: "",
    phone: "",
    password: "",
    isActive: true,
    role,
  };
}

function RoleBadge({ role }: { role: Role }) {
  return (
    <Badge tone={ROLE_TONE[role]} className="px-2 py-0.5">
      {ROLE_LABELS[role]}
    </Badge>
  );
}

export function StaffManager({
  initialStaff,
  currentUserId,
  currentUserRole,
  assignableRoles,
}: {
  initialStaff: StaffMember[];
  currentUserId: string;
  currentUserRole: Role;
  assignableRoles: Role[];
}) {
  const router = useRouter();
  const [staff, setStaff] = useState(initialStaff);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">(
    "ALL",
  );
  const [roleFilter, setRoleFilter] = useState<"ALL" | Role>("ALL");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [form, setForm] = useState<StaffFormState>(() =>
    blankForm(assignableRoles[0] ?? "STAFF_PENJUALAN"),
  );
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeCount = staff.filter((member) => member.isActive).length;
  const inactiveCount = staff.length - activeCount;
  const isSelf = editing?.id === currentUserId;

  const roleCounts = useMemo(() => {
    const counts = new Map<Role, number>();
    for (const role of USER_ROLES) counts.set(role, 0);
    for (const member of staff) {
      counts.set(member.role, (counts.get(member.role) ?? 0) + 1);
    }
    return counts;
  }, [staff]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return staff.filter((member) => {
      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE" ? member.isActive : !member.isActive);
      const matchesRole = roleFilter === "ALL" || member.role === roleFilter;
      const matchesQuery =
        !query ||
        member.name.toLowerCase().includes(query) ||
        member.username.toLowerCase().includes(query) ||
        member.email?.toLowerCase().includes(query) ||
        member.phone?.includes(query);
      return matchesStatus && matchesRole && matchesQuery;
    });
  }, [staff, search, statusFilter, roleFilter]);

  // Role akun sendiri harus tetap tampil walau aktor tidak boleh memberikannya.
  const modalRoleOptions = useMemo(() => {
    if (assignableRoles.includes(form.role)) return assignableRoles;
    return [form.role, ...assignableRoles];
  }, [assignableRoles, form.role]);

  function openCreate() {
    const defaultRole = assignableRoles.includes("STAFF_PENJUALAN")
      ? "STAFF_PENJUALAN"
      : (assignableRoles[0] ?? "STAFF_PENJUALAN");
    setEditing(null);
    setForm(blankForm(defaultRole));
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  function openEdit(member: StaffMember) {
    if (!member.canManage) return;
    setEditing(member);
    setForm({
      name: member.name,
      username: member.username,
      email: member.email ?? "",
      phone: member.phone ?? "",
      password: "",
      isActive: member.isActive,
      role: member.role,
    });
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  async function revokeSessions(member: StaffMember) {
    if (
      !window.confirm(
        `Keluarkan ${member.name} dari semua perangkat? Pengguna harus login ulang.`,
      )
    ) {
      return;
    }
    setRevoking(true);
    const result = await apiRequest<{ ok: true }>(
      `/api/admin/staff/${member.id}/sessions`,
      { method: "DELETE" },
    );
    setRevoking(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(`${member.name} sudah dikeluarkan dari semua perangkat.`);
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setFields({});

    const payload = {
      name: form.name,
      username: form.username,
      email: form.email.trim() || undefined,
      phone: form.phone.trim() || undefined,
      role: form.role,
      ...(form.password ? { password: form.password } : {}),
      ...(editing ? { isActive: form.isActive } : {}),
    };
    const result = editing
      ? await apiRequest<StaffResponse>(`/api/admin/staff/${editing.id}`, {
          method: "PATCH",
          json: payload,
        })
      : await apiRequest<StaffResponse>("/api/admin/staff", {
          method: "POST",
          json: payload,
        });

    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    const saved = result.data.staff;
    if (editing) {
      setStaff((current) =>
        current.map((member) =>
          member.id === editing.id
            ? {
                ...member,
                ...saved,
                email: saved.email,
                phone: saved.phone,
              }
            : member,
        ),
      );
      toast.success("Data pengguna diperbarui.");
    } else {
      setStaff((current) => [
        {
          ...saved,
          canManage: true,
          totalShifts: 0,
          totalSales: 0,
        },
        ...current,
      ]);
      toast.success("Akun berhasil dibuat.");
    }
    setModalOpen(false);
    router.refresh();
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <UsersRound className="size-3.5" />
            Tim CIBOM
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Kelola pengguna
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Buat akun, atur role &amp; akses, dan pantau tim.
          </p>
        </div>
        <Button
          onClick={openCreate}
          size="sm"
          className="min-h-11 w-fit text-sm sm:min-h-9"
        >
          <CirclePlus className="size-4" />
          Tambah pengguna
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <Summary
          label="Total akun"
          value={`${staff.length}`}
          icon={<UsersRound className="size-4" />}
        />
        <Summary
          label="Aktif"
          value={`${activeCount}`}
          icon={<UserCheck className="size-4" />}
          tone="success"
        />
        <Summary
          label="Nonaktif"
          value={`${inactiveCount}`}
          icon={<UserX className="size-4" />}
          tone={inactiveCount > 0 ? "danger" : "neutral"}
        />
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-2.5 border-b border-line/80 p-3.5 sm:p-4">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#ad9a8a]" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari nama, username, kontak..."
                className="min-h-11 rounded-lg pl-9 text-base sm:min-h-10 sm:text-sm"
                aria-label="Cari pengguna"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { value: "ALL" as const, label: "Semua" },
                { value: "ACTIVE" as const, label: "Aktif" },
                { value: "INACTIVE" as const, label: "Nonaktif" },
              ].map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => setStatusFilter(filter.value)}
                  className={cn(
                    "inline-flex min-h-11 items-center justify-center rounded-full border px-3 text-xs font-semibold transition sm:min-h-9",
                    statusFilter === filter.value
                      ? "border-espresso bg-espresso text-white"
                      : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
                  )}
                >
                  {filter.label}
                </button>
              ))}
              <span className="ml-1 text-xs text-muted-foreground">
                {filtered.length} akun
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-semibold text-muted-foreground">
              Role:
            </span>
            <button
              type="button"
              onClick={() => setRoleFilter("ALL")}
              className={cn(
                "inline-flex min-h-11 items-center justify-center rounded-full border px-3 text-xs font-semibold transition sm:min-h-9",
                roleFilter === "ALL"
                  ? "border-espresso bg-espresso text-white"
                  : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
              )}
            >
              Semua role
            </button>
            {USER_ROLES.map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setRoleFilter(role)}
                className={cn(
                  "inline-flex min-h-11 items-center justify-center gap-1 rounded-full border px-3 text-xs font-semibold transition sm:min-h-9",
                  roleFilter === role
                    ? "border-espresso bg-espresso text-white"
                    : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
                )}
              >
                {ROLE_LABELS[role]}
                <span
                  className={cn(
                    "rounded-full px-1.5 text-xs",
                    roleFilter === role
                      ? "bg-white/15 text-white"
                      : "bg-[#f5ede4] text-[#755f4f]",
                  )}
                >
                  {roleCounts.get(role) ?? 0}
                </span>
              </button>
            ))}
          </div>
        </div>

        {filtered.length > 0 ? (
          <>
            <div className="hidden grid-cols-[1.4fr_1.2fr_0.65fr_0.7fr_0.6fr_auto] gap-3 border-b border-line/70 bg-[#fffaf3] px-5 py-2 text-xs font-bold tracking-wide text-muted-foreground uppercase lg:grid">
              <span>Pengguna</span>
              <span>Kontak</span>
              <span>Status</span>
              <span>Shift</span>
              <span className="text-right">Omzet</span>
              <span className="w-12 text-right">Aksi</span>
            </div>
            <div className="divide-y divide-line/70">
              {filtered.map((member) => {
                const isSales = member.role === "STAFF_PENJUALAN";
                return (
                  <div
                    key={member.id}
                    className="flex flex-wrap items-center gap-3 px-4 py-3 transition hover:bg-[#fffaf3] sm:px-5 lg:grid lg:grid-cols-[1.4fr_1.2fr_0.65fr_0.7fr_0.6fr_auto] lg:gap-3"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5 lg:flex-none">
                      <Avatar name={member.name} size="md" tone="brand" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-bold text-ink">
                            {member.name}
                          </p>
                          <RoleBadge role={member.role} />
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          @{member.username}
                        </p>
                      </div>
                    </div>

                    <div className="hidden min-w-0 lg:block">
                      <p className="truncate text-xs text-ink">
                        {member.email ?? "Tanpa email"}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {member.phone ? formatPhone(member.phone) : "Tanpa no. HP"}
                      </p>
                    </div>

                    <div className="hidden lg:block">
                      <Badge tone={member.isActive ? "success" : "danger"} dot>
                        {member.isActive ? "Aktif" : "Nonaktif"}
                      </Badge>
                    </div>

                    <div className="hidden text-xs text-muted-foreground lg:block">
                      {isSales ? (
                        <>
                          <p className="font-semibold text-ink">
                            {member.totalShifts} shift
                          </p>
                          <p className="mt-0.5">
                            sejak {formatDate(member.createdAt, { year: undefined })}
                          </p>
                        </>
                      ) : (
                        <p className="text-muted-foreground">—</p>
                      )}
                    </div>

                    <div className="hidden text-right lg:block">
                      {isSales ? (
                        <>
                          <p className="text-sm font-bold text-ink">
                            {formatRupiah(member.totalSales)}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            total omzet
                          </p>
                        </>
                      ) : (
                        <p className="text-sm text-muted-foreground">—</p>
                      )}
                    </div>

                    <div className="ml-auto flex items-center gap-1.5 lg:ml-0 lg:justify-end">
                      <Badge
                        tone={member.isActive ? "success" : "danger"}
                        className="lg:hidden"
                        dot
                      >
                        {member.isActive ? "Aktif" : "Nonaktif"}
                      </Badge>
                      {member.canManage ? (
                        <button
                          type="button"
                          onClick={() => openEdit(member)}
                          className="grid size-11 place-items-center rounded-lg border border-line bg-white text-muted-foreground transition hover:border-[#d8c5b4] hover:text-ink sm:size-8"
                          aria-label={`Edit ${member.name}`}
                        >
                          <Pencil className="size-3.5" />
                        </button>
                      ) : (
                        <span className="inline-flex min-h-11 items-center rounded-lg border border-line bg-[#f8f1e8] px-2.5 text-xs font-semibold text-muted-foreground sm:min-h-8">
                          Hanya baca
                        </span>
                      )}
                    </div>

                    <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed border-line/70 pt-2 text-xs lg:hidden">
                      <span className="text-muted-foreground">
                        {member.email ?? member.phone ?? "Kontak belum diisi"}
                      </span>
                      {isSales ? (
                        <span className="ml-auto font-semibold text-ink">
                          {member.totalShifts} shift ·{" "}
                          {formatRupiah(member.totalSales)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<UsersRound className="size-5" />}
              title="Tidak ada pengguna ditemukan"
              description={
                staff.length === 0
                  ? "Tambahkan akun pertama untuk mulai bekerja."
                  : "Coba ubah kata kunci atau filter status/role."
              }
              action={
                staff.length === 0 ? (
                  <Button
                    size="sm"
                    onClick={openCreate}
                    className="min-h-11 text-sm sm:min-h-9"
                  >
                    <CirclePlus className="size-3.5" />
                    Tambah pengguna
                  </Button>
                ) : null
              }
            />
          </div>
        )}
      </section>

      <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-white px-4 py-3">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-leaf" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Anda masuk sebagai {ROLE_LABELS[currentUserRole]}. Form hanya
          menampilkan role yang boleh Anda kelola. Akun dengan level lebih tinggi
          tampil sebagai hanya baca. Pengguna bisa masuk dengan username, email,
          atau nomor HP.
        </p>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editing ? "Edit akun pengguna" : "Tambah pengguna baru"}
        description={
          editing
            ? "Perbarui data, role, atau status akses pengguna."
            : "Buat akun baru. Password bisa dibagikan setelah tersimpan."
        }
        size="md"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="min-h-11 flex-1 sm:min-h-9"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="staff-form"
              className="min-h-11 flex-1 sm:min-h-9"
              loading={saving}
            >
              {editing ? "Simpan perubahan" : "Buat akun"}
            </Button>
          </div>
        }
      >
        <form id="staff-form" onSubmit={submitForm} className="space-y-3.5">
          <Field
            label="Nama lengkap"
            htmlFor="staff-name"
            required
            error={fields.name}
          >
            <Input
              id="staff-name"
              value={form.name}
              onChange={(event) =>
                setForm((current) => ({ ...current, name: event.target.value }))
              }
              placeholder="mis. Rina Kartika"
              autoFocus
              maxLength={80}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Username"
              htmlFor="staff-username"
              required
              hint="Dipakai untuk login"
              error={fields.username}
            >
              <Input
                id="staff-username"
                value={form.username}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    username: event.target.value.toLowerCase().replace(/\s/g, ""),
                  }))
                }
                placeholder="mis. rina"
                maxLength={30}
              />
            </Field>
            <Field
              label="No. HP"
              htmlFor="staff-phone"
              optional
              error={fields.phone}
            >
              <Input
                id="staff-phone"
                value={form.phone}
                onChange={(event) =>
                  setForm((current) => ({ ...current, phone: event.target.value }))
                }
                placeholder="0812xxxxxxx"
                inputMode="tel"
              />
            </Field>
          </div>

          <Field label="Email" htmlFor="staff-email" optional error={fields.email}>
            <Input
              id="staff-email"
              type="email"
              value={form.email}
              onChange={(event) =>
                setForm((current) => ({ ...current, email: event.target.value }))
              }
              placeholder="nama@email.com"
            />
          </Field>

          <Field
            label="Role"
            htmlFor="staff-role"
            required
            hint={
              isSelf
                ? "Role akun sendiri tidak dapat diubah."
                : "Akses yang diberikan ke akun ini."
            }
            error={fields.role}
          >
            <Select
              id="staff-role"
              value={form.role}
              disabled={isSelf}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  role: event.target.value as Role,
                }))
              }
            >
              {modalRoleOptions.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label={editing ? "Password baru" : "Password awal"}
            htmlFor="staff-password"
            required={!editing}
            optional={Boolean(editing)}
            hint={
              editing
                ? "Biarkan kosong jika tidak ingin mengganti password."
                : "Minimal 6 karakter. Berikan ke pengguna untuk login pertama."
            }
            error={fields.password}
          >
            <Input
              id="staff-password"
              type="text"
              value={form.password}
              onChange={(event) =>
                setForm((current) => ({ ...current, password: event.target.value }))
              }
              placeholder={editing ? "Kosongkan jika tetap" : "Minimal 6 karakter"}
              autoComplete="new-password"
            />
          </Field>

          {editing ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <div>
                <p className="text-sm font-semibold text-ink">
                  Akses akun aktif
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {isSelf
                    ? "Akun sendiri tidak dapat dinonaktifkan dari halaman ini."
                    : "Nonaktifkan untuk membekukan akses segera. Shift yang masih berjalan tetap terbuka dan bisa ditutup paksa dari halaman detail shift."}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.isActive}
                aria-disabled={isSelf}
                disabled={isSelf}
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    isActive: !current.isActive,
                  }))
                }
                className={cn(
                  "relative h-6 w-11 shrink-0 rounded-full transition",
                  form.isActive ? "bg-leaf" : "bg-[#d9ccbe]",
                  isSelf && "cursor-not-allowed opacity-60",
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-sm transition",
                    form.isActive && "translate-x-5",
                  )}
                />
              </button>
            </div>
          ) : null}

          {editing && !isSelf ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <div>
                <p className="text-sm font-semibold text-ink">
                  Keluarkan dari semua perangkat
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Pakai jika HP hilang atau akun dipakai orang lain. Ganti
                  password atau role juga otomatis mengeluarkan semua perangkat.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-11 shrink-0 text-sm sm:min-h-9"
                disabled={revoking}
                onClick={() => void revokeSessions(editing)}
              >
                {revoking ? "Memproses..." : "Keluarkan"}
              </Button>
            </div>
          ) : null}

          {error ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-xs leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="flex items-start gap-2 rounded-xl bg-[#f8f1e8] px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
            <KeyRound className="mt-0.5 size-3.5 shrink-0" />
            Staff penjualan hanya bisa melihat shift miliknya sendiri. Perubahan
            role langsung membatalkan sesi lama agar akses baru berlaku.
          </div>
        </form>
      </Modal>
    </div>
  );
}

function Summary({
  label,
  value,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  tone?: "neutral" | "success" | "danger";
}) {
  return (
    <div className="card-flat flex items-center gap-2.5 p-3">
      <span
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-lg",
          tone === "success"
            ? "bg-leaf-soft text-leaf"
            : tone === "danger"
              ? "bg-berry-soft text-berry"
              : "bg-[#f8f1e8] text-[#8d7662]",
        )}
      >
        {icon}
      </span>
      <div>
        <p className="text-xs font-semibold text-muted-foreground">{label}</p>
        <p className="font-display text-lg leading-tight font-bold text-ink">
          {value}
        </p>
      </div>
    </div>
  );
}
