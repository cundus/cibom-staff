"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CircleAlert,
  CirclePlus,
  Inbox,
  KeyRound,
  Link2,
  Pencil,
  RotateCcw,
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
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import { cn, formatDate, formatRupiah } from "@/lib/format";
import { formatPhone, suggestUsername } from "@/lib/normalize";
import {
  ROLE_LABELS,
  USER_ROLES,
  type Role,
} from "@/lib/permissions";
import type { StaffMember, StaffRegistrationItem } from "@/queries";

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
    mustChangePassword: boolean;
    role: Role;
    createdAt: string;
  };
};

type StaffRecord = StaffResponse["staff"];

type ApproveResponse = {
  registration: StaffRegistrationItem;
  staff: StaffRecord;
};

type RejectResponse = {
  registration: StaffRegistrationItem;
};

type ResetPasswordResponse = {
  staff: StaffRecord;
};

type RegistrationFilter = "PENDING" | "APPROVED" | "REJECTED" | "ALL";

const ROLE_TONE = {
  STAFF_PENJUALAN: "neutral",
  STAFF_PRODUKSI: "brand",
  ADMIN: "warning",
  OWNER: "success",
  DEVELOPER: "dark",
} as const;

const REGISTRATION_STATUS_META = {
  PENDING: { label: "Menunggu", tone: "warning" },
  APPROVED: { label: "Disetujui", tone: "success" },
  REJECTED: { label: "Ditolak", tone: "danger" },
} as const;

const REGISTRATION_FILTERS: { value: RegistrationFilter; label: string }[] = [
  { value: "PENDING", label: "Menunggu" },
  { value: "APPROVED", label: "Disetujui" },
  { value: "REJECTED", label: "Ditolak" },
  { value: "ALL", label: "Semua" },
];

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
  initialRegistrations,
  currentUserId,
  currentUserRole,
  assignableRoles,
}: {
  initialStaff: StaffMember[];
  initialRegistrations: StaffRegistrationItem[];
  currentUserId: string;
  currentUserRole: Role;
  assignableRoles: Role[];
}) {
  const router = useRouter();
  const [staff, setStaff] = useState(initialStaff);
  const [registrations, setRegistrations] = useState(initialRegistrations);
  const [tab, setTab] = useState<"USERS" | "REGISTRATIONS">("USERS");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">(
    "ALL",
  );
  const [roleFilter, setRoleFilter] = useState<"ALL" | Role>("ALL");

  const [registrationStatus, setRegistrationStatus] =
    useState<RegistrationFilter>("PENDING");
  const [registrationSearch, setRegistrationSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [form, setForm] = useState<StaffFormState>(() =>
    blankForm(assignableRoles[0] ?? "STAFF_PENJUALAN"),
  );
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [approving, setApproving] = useState<StaffRegistrationItem | null>(
    null,
  );
  const [approveForm, setApproveForm] = useState<{
    username: string;
    role: Role;
  }>({ username: "", role: "STAFF_PENJUALAN" });
  const [approveFields, setApproveFields] = useState<Record<string, string>>(
    {},
  );
  const [approveError, setApproveError] = useState<string | null>(null);
  const [approveSaving, setApproveSaving] = useState(false);

  const [rejecting, setRejecting] = useState<StaffRegistrationItem | null>(
    null,
  );
  const [rejectReason, setRejectReason] = useState("");
  const [rejectFields, setRejectFields] = useState<Record<string, string>>({});
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [rejectSaving, setRejectSaving] = useState(false);

  const activeCount = staff.filter((member) => member.isActive).length;
  const inactiveCount = staff.length - activeCount;
  const isSelf = editing?.id === currentUserId;

  const canManageRegistration =
    currentUserRole === "ADMIN" ||
    currentUserRole === "OWNER" ||
    currentUserRole === "DEVELOPER";

  const pendingCount = registrations.filter(
    (registration) => registration.status === "PENDING",
  ).length;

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

  const filteredRegistrations = useMemo(() => {
    const query = registrationSearch.trim().toLowerCase();
    const rawDigits = registrationSearch.replace(/\D/g, "");
    const phoneQuery = rawDigits.startsWith("0")
      ? `62${rawDigits.slice(1)}`
      : rawDigits;
    return registrations.filter((registration) => {
      const matchesStatus =
        registrationStatus === "ALL" ||
        registration.status === registrationStatus;
      const matchesQuery =
        !query ||
        registration.name.toLowerCase().includes(query) ||
        registration.email.toLowerCase().includes(query) ||
        registration.phone.includes(query) ||
        (phoneQuery.length > 0 && registration.phone.includes(phoneQuery));
      return matchesStatus && matchesQuery;
    });
  }, [registrations, registrationSearch, registrationStatus]);

  // Role akun sendiri harus tetap tampil walau aktor tidak boleh memberikannya.
  const modalRoleOptions = useMemo(() => {
    if (assignableRoles.includes(form.role)) return assignableRoles;
    return [form.role, ...assignableRoles];
  }, [assignableRoles, form.role]);

  function canResetPassword(member: { canManage: boolean; id: string }) {
    return (
      canManageRegistration &&
      member.canManage &&
      member.id !== currentUserId
    );
  }

  async function copyRegistrationLink() {
    const link = `${window.location.origin}/daftar`;
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link pendaftaran disalin.");
    } catch {
      toast.error(`Tidak bisa menyalin otomatis. Salin manual: ${link}`);
    }
  }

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

  function openApprove(registration: StaffRegistrationItem) {
    const defaultRole = assignableRoles.includes("STAFF_PENJUALAN")
      ? "STAFF_PENJUALAN"
      : (assignableRoles[0] ?? "STAFF_PENJUALAN");
    setApproving(registration);
    setApproveForm({
      username: suggestUsername(registration.name, registration.email),
      role: defaultRole,
    });
    setApproveFields({});
    setApproveError(null);
  }

  function openReject(registration: StaffRegistrationItem) {
    setRejecting(registration);
    setRejectReason("");
    setRejectFields({});
    setRejectError(null);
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

  async function resetPassword(member: StaffMember) {
    if (
      !window.confirm(
        `Reset password ${member.name} ke 123456? Pengguna wajib mengganti password saat login berikutnya.`,
      )
    ) {
      return false;
    }
    setResettingId(member.id);
    const result = await apiRequest<ResetPasswordResponse>(
      `/api/admin/staff/${member.id}/reset-password`,
      { method: "POST" },
    );
    setResettingId(null);
    if (!result.ok) {
      toast.error(result.error);
      return false;
    }

    setStaff((current) =>
      current.map((item) =>
        item.id === member.id ? { ...item, mustChangePassword: true } : item,
      ),
    );
    toast.success(
      `Password ${member.name} direset ke 123456. Pengguna wajib mengganti password saat login berikutnya.`,
    );
    router.refresh();
    return true;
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

  async function submitApprove(event: React.FormEvent) {
    event.preventDefault();
    if (!approving) return;

    setApproveSaving(true);
    setApproveError(null);
    setApproveFields({});

    const result = await apiRequest<ApproveResponse>(
      `/api/admin/staff/registrations/${approving.id}/approve`,
      { method: "POST", json: approveForm },
    );

    setApproveSaving(false);

    if (!result.ok) {
      if (
        result.status === 409 &&
        (!result.fields || Object.keys(result.fields).length === 0)
      ) {
        toast.error(result.error);
        setApproving(null);
        router.refresh();
        return;
      }
      setApproveError(result.error);
      setApproveFields(result.fields ?? {});
      return;
    }

    const savedRegistration = result.data.registration;
    setRegistrations((current) =>
      current.map((item) =>
        item.id === savedRegistration.id
          ? { ...savedRegistration, reviewedByName: "Anda" }
          : item,
      ),
    );
    setStaff((current) => [
      {
        ...result.data.staff,
        canManage: true,
        totalShifts: 0,
        totalSales: 0,
      },
      ...current,
    ]);
    setApproving(null);
    toast.success(
      `Pendaftaran ${savedRegistration.name} diverifikasi. Password awal 123456.`,
    );
    router.refresh();
  }

  async function submitReject(event: React.FormEvent) {
    event.preventDefault();
    if (!rejecting) return;
    if (rejectReason.trim().length < 3) {
      setRejectFields({
        reason: "Alasan penolakan minimal 3 karakter",
      });
      return;
    }

    setRejectSaving(true);
    setRejectError(null);
    setRejectFields({});

    const result = await apiRequest<RejectResponse>(
      `/api/admin/staff/registrations/${rejecting.id}/reject`,
      { method: "POST", json: { reason: rejectReason.trim() } },
    );

    setRejectSaving(false);

    if (!result.ok) {
      if (
        result.status === 409 &&
        (!result.fields || Object.keys(result.fields).length === 0)
      ) {
        toast.error(result.error);
        setRejecting(null);
        router.refresh();
        return;
      }
      setRejectError(result.error);
      setRejectFields(result.fields ?? {});
      return;
    }

    const savedRegistration = result.data.registration;
    setRegistrations((current) =>
      current.map((item) =>
        item.id === savedRegistration.id
          ? { ...savedRegistration, reviewedByName: "Anda" }
          : item,
      ),
    );
    setRejecting(null);
    toast.success("Pendaftaran ditolak.");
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
            Buat akun, atur role &amp; akses, dan verifikasi pendaftar baru.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => void copyRegistrationLink()}
            size="sm"
            className="min-h-11 w-fit text-sm sm:min-h-9"
          >
            <Link2 className="size-4" />
            Salin link daftar
          </Button>
          <Button
            onClick={openCreate}
            size="sm"
            className="min-h-11 w-fit text-sm sm:min-h-9"
          >
            <CirclePlus className="size-4" />
            Tambah pengguna
          </Button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Kelola pengguna"
        className="flex w-full gap-1 rounded-full border border-line bg-white p-1 sm:w-fit"
      >
        {[
          { value: "USERS" as const, label: "Daftar pengguna", count: 0 },
          {
            value: "REGISTRATIONS" as const,
            label: "Pendaftaran masuk",
            count: pendingCount,
          },
        ].map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={tab === item.value}
            onClick={() => setTab(item.value)}
            className={cn(
              "inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition sm:min-h-9 sm:flex-none",
              tab === item.value
                ? "bg-espresso text-white"
                : "text-muted-foreground hover:text-ink",
            )}
          >
            {item.label}
            {item.count > 0 ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[11px] leading-none",
                  tab === item.value
                    ? "bg-white/15 text-white"
                    : "bg-sun-soft text-[#8a6107]",
                )}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {tab === "USERS" ? (
        <>
          {pendingCount > 0 ? (
            <div className="flex flex-col gap-2.5 rounded-2xl border border-[#f0d9a8] bg-sun-soft px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white text-[#8a6107]">
                  <Inbox className="size-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {pendingCount} pendaftar menunggu verifikasi
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#8a6107]">
                    Periksa data pendaftar, lalu buat akun dengan role yang
                    sesuai.
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="min-h-11 w-fit text-sm sm:min-h-9"
                onClick={() => setTab("REGISTRATIONS")}
              >
                Lihat pendaftaran
              </Button>
            </div>
          ) : null}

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
                              {member.mustChangePassword ? (
                                <Badge tone="warning" className="px-2 py-0.5">
                                  Wajib ganti password
                                </Badge>
                              ) : null}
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
                            {member.phone
                              ? formatPhone(member.phone)
                              : "Tanpa no. HP"}
                          </p>
                        </div>

                        <div className="hidden lg:block">
                          <Badge
                            tone={member.isActive ? "success" : "danger"}
                            dot
                          >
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
                                sejak{" "}
                                {formatDate(member.createdAt, {
                                  year: undefined,
                                })}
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
                          {canResetPassword(member) ? (
                            <button
                              type="button"
                              onClick={() => void resetPassword(member)}
                              disabled={resettingId === member.id}
                              title="Reset password ke 123456"
                              aria-label={`Reset password ${member.name} ke 123456`}
                              className="grid size-11 place-items-center rounded-lg border border-line bg-white text-muted-foreground transition hover:border-[#d8c5b4] hover:text-berry disabled:opacity-60 sm:size-8"
                            >
                              <RotateCcw className="size-3.5" />
                            </button>
                          ) : null}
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
                            {member.email ??
                              member.phone ??
                              "Kontak belum diisi"}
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
              menampilkan role yang boleh Anda kelola. Akun dengan level lebih
              tinggi tampil sebagai hanya baca. Pengguna bisa masuk dengan
              username, email, atau nomor HP.
            </p>
          </div>
        </>
      ) : (
        <section className="card overflow-hidden">
          <div className="flex flex-col gap-2.5 border-b border-line/80 p-3.5 sm:p-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#ad9a8a]" />
                <Input
                  value={registrationSearch}
                  onChange={(event) => setRegistrationSearch(event.target.value)}
                  placeholder="Cari nama, email, atau no. HP..."
                  className="min-h-11 rounded-lg pl-9 text-base sm:min-h-10 sm:text-sm"
                  aria-label="Cari pendaftaran"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {REGISTRATION_FILTERS.map((filter) => (
                  <button
                    key={filter.value}
                    type="button"
                    onClick={() => setRegistrationStatus(filter.value)}
                    className={cn(
                      "inline-flex min-h-11 items-center justify-center rounded-full border px-3 text-xs font-semibold transition sm:min-h-9",
                      registrationStatus === filter.value
                        ? "border-espresso bg-espresso text-white"
                        : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
                    )}
                  >
                    {filter.label}
                  </button>
                ))}
                <span className="ml-1 text-xs text-muted-foreground">
                  {filteredRegistrations.length} pendaftar
                </span>
              </div>
            </div>
          </div>

          {filteredRegistrations.length > 0 ? (
            <div className="divide-y divide-line/70">
              {filteredRegistrations.map((registration) => {
                const meta =
                  REGISTRATION_STATUS_META[registration.status];
                const canDecide =
                  registration.status === "PENDING" &&
                  canManageRegistration;
                return (
                  <div
                    key={registration.id}
                    className="px-4 py-3.5 transition hover:bg-[#fffaf3] sm:px-5"
                  >
                    <div className="flex flex-wrap items-start gap-3">
                      <Avatar name={registration.name} size="md" tone="brand" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-bold text-ink">
                            {registration.name}
                          </p>
                          <Badge tone={meta.tone} dot>
                            {meta.label}
                          </Badge>
                          {registration.status === "APPROVED" &&
                          registration.assignedRole ? (
                            <RoleBadge role={registration.assignedRole} />
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-ink">
                          {registration.email}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {formatPhone(registration.phone)}
                        </p>
                      </div>
                      <div className="text-right text-xs text-muted-foreground">
                        <p>Daftar {formatDate(registration.createdAt)}</p>
                        {registration.reviewedAt ? (
                          <p className="mt-0.5">
                            {registration.status === "APPROVED"
                              ? "Disetujui"
                              : "Ditolak"}{" "}
                            {formatDate(registration.reviewedAt)}
                            {registration.reviewedByName
                              ? ` · ${registration.reviewedByName}`
                              : ""}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {registration.status === "REJECTED" &&
                    registration.rejectionReason ? (
                      <div className="mt-3 rounded-xl bg-berry-soft px-3 py-2.5 text-xs leading-relaxed text-berry">
                        <span className="font-semibold">
                          Alasan penolakan:
                        </span>{" "}
                        {registration.rejectionReason}
                      </div>
                    ) : null}

                    {canDecide ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          className="min-h-11 text-sm sm:min-h-9"
                          onClick={() => openApprove(registration)}
                        >
                          <UserCheck className="size-3.5" />
                          Verifikasi
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="min-h-11 text-sm sm:min-h-9"
                          onClick={() => openReject(registration)}
                        >
                          <UserX className="size-3.5" />
                          Tolak
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-4 sm:p-5">
              <EmptyState
                icon={<Inbox className="size-5" />}
                title={
                  registrations.length === 0
                    ? "Belum ada pendaftaran"
                    : "Tidak ada pendaftaran pada filter ini"
                }
                description={
                  registrations.length === 0
                    ? "Bagikan link /daftar agar calon karyawan bisa mendaftar mandiri."
                    : "Coba ubah kata kunci atau pilih status lain."
                }
              />
            </div>
          )}
        </section>
      )}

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
                  setForm((current) => ({
                    ...current,
                    phone: event.target.value,
                  }))
                }
                placeholder="0812xxxxxxx"
                inputMode="tel"
              />
            </Field>
          </div>

          <Field
            label="Email"
            htmlFor="staff-email"
            optional
            error={fields.email}
          >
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
                setForm((current) => ({
                  ...current,
                  password: event.target.value,
                }))
              }
              placeholder={
                editing ? "Kosongkan jika tetap" : "Minimal 6 karakter"
              }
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

          {editing && canResetPassword(editing) ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <div>
                <p className="text-sm font-semibold text-ink">
                  Reset password ke 123456
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Password kembali ke password awal dan pengguna wajib
                  menggantinya saat login berikutnya. Semua perangkat lama
                  otomatis keluar.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-11 shrink-0 text-sm sm:min-h-9"
                disabled={resettingId === editing.id}
                onClick={async () => {
                  const done = await resetPassword(editing);
                  if (done) setModalOpen(false);
                }}
              >
                <RotateCcw className="size-3.5" />
                Reset ke 123456
              </Button>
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

      <Modal
        open={approving !== null}
        onClose={() => {
          if (!approveSaving) setApproving(null);
        }}
        title="Verifikasi pendaftaran"
        description="Buat akun staff dari data pendaftar."
        size="md"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="min-h-11 flex-1 sm:min-h-9"
              onClick={() => setApproving(null)}
              disabled={approveSaving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="approve-registration-form"
              className="min-h-11 flex-1 sm:min-h-9"
              loading={approveSaving}
            >
              Verifikasi &amp; buat akun
            </Button>
          </div>
        }
      >
        {approving ? (
          <form
            id="approve-registration-form"
            onSubmit={submitApprove}
            className="space-y-3.5"
          >
            <div className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <p className="text-sm font-bold text-ink">{approving.name}</p>
              <p className="mt-1 truncate text-xs text-ink">
                {approving.email}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatPhone(approving.phone)}
              </p>
            </div>

            <Field
              label="Username"
              htmlFor="approve-username"
              required
              hint="Dipakai untuk login. Ubah bila sudah dipakai akun lain."
              error={approveFields.username}
            >
              <Input
                id="approve-username"
                value={approveForm.username}
                onChange={(event) =>
                  setApproveForm((current) => ({
                    ...current,
                    username: event.target.value
                      .toLowerCase()
                      .replace(/\s/g, ""),
                  }))
                }
                placeholder="mis. rina.kartika"
                maxLength={30}
                autoFocus
              />
            </Field>

            <Field
              label="Role"
              htmlFor="approve-role"
              required
              hint="Akses yang diberikan ke akun baru."
              error={approveFields.role}
            >
              <Select
                id="approve-role"
                value={approveForm.role}
                onChange={(event) =>
                  setApproveForm((current) => ({
                    ...current,
                    role: event.target.value as Role,
                  }))
                }
              >
                {assignableRoles.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="flex items-start gap-2 rounded-xl bg-sun-soft px-3 py-2.5 text-xs leading-relaxed text-[#8a6107]">
              <KeyRound className="mt-0.5 size-3.5 shrink-0" />
              Password awal otomatis{" "}
              <span className="font-bold">123456</span>. Karyawan wajib
              mengganti password saat login pertama.
            </div>

            {approveError ? (
              <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-xs leading-relaxed text-berry">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span>{approveError}</span>
              </div>
            ) : null}
          </form>
        ) : null}
      </Modal>

      <Modal
        open={rejecting !== null}
        onClose={() => {
          if (!rejectSaving) setRejecting(null);
        }}
        title="Tolak pendaftaran"
        description="Pendaftar dapat mendaftar ulang setelah ditolak."
        size="md"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="min-h-11 flex-1 sm:min-h-9"
              onClick={() => setRejecting(null)}
              disabled={rejectSaving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="danger"
              form="reject-registration-form"
              className="min-h-11 flex-1 sm:min-h-9"
              loading={rejectSaving}
            >
              Tolak pendaftaran
            </Button>
          </div>
        }
      >
        {rejecting ? (
          <form
            id="reject-registration-form"
            onSubmit={submitReject}
            className="space-y-3.5"
          >
            <div className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <p className="text-sm font-bold text-ink">{rejecting.name}</p>
              <p className="mt-1 truncate text-xs text-ink">{rejecting.email}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatPhone(rejecting.phone)}
              </p>
            </div>

            <Field
              label="Alasan penolakan"
              htmlFor="reject-reason"
              required
              hint="Minimal 3 karakter, jelas dan sopan."
              error={rejectFields.reason}
            >
              <Textarea
                id="reject-reason"
                value={rejectReason}
                onChange={(event) => setRejectReason(event.target.value)}
                placeholder="mis. Data belum lengkap, silakan daftar ulang dengan nomor HP aktif."
                maxLength={300}
                required
                autoFocus
              />
            </Field>

            {rejectError ? (
              <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-xs leading-relaxed text-berry">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span>{rejectError}</span>
              </div>
            ) : null}
          </form>
        ) : null}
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
