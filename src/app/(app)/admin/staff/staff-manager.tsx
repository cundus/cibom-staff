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
import { Field, Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import { cn, formatDate, formatRupiah } from "@/lib/format";
import { formatPhone } from "@/lib/normalize";
import type { StaffMember } from "@/queries";

type StaffFormState = {
  name: string;
  username: string;
  email: string;
  phone: string;
  password: string;
  isActive: boolean;
};

type StaffResponse = {
  staff: {
    id: string;
    name: string;
    username: string;
    email: string | null;
    phone: string | null;
    isActive: boolean;
    createdAt: string;
  };
};

const emptyForm: StaffFormState = {
  name: "",
  username: "",
  email: "",
  phone: "",
  password: "",
  isActive: true,
};

export function StaffManager({ initialStaff }: { initialStaff: StaffMember[] }) {
  const router = useRouter();
  const [staff, setStaff] = useState(initialStaff);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">(
    "ALL",
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [form, setForm] = useState<StaffFormState>(emptyForm);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeCount = staff.filter((member) => member.isActive).length;
  const inactiveCount = staff.length - activeCount;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return staff.filter((member) => {
      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE" ? member.isActive : !member.isActive);
      const matchesQuery =
        !query ||
        member.name.toLowerCase().includes(query) ||
        member.username.toLowerCase().includes(query) ||
        member.email?.toLowerCase().includes(query) ||
        member.phone?.includes(query);
      return matchesStatus && matchesQuery;
    });
  }, [staff, search, statusFilter]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  function openEdit(member: StaffMember) {
    setEditing(member);
    setForm({
      name: member.name,
      username: member.username,
      email: member.email ?? "",
      phone: member.phone ?? "",
      password: "",
      isActive: member.isActive,
    });
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  async function revokeSessions(member: StaffMember) {
    if (
      !window.confirm(
        `Keluarkan ${member.name} dari semua perangkat? Staff harus login ulang.`,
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
      toast.success("Data staff diperbarui.");
    } else {
      setStaff((current) => [
        {
          ...saved,
          totalShifts: 0,
          totalSales: 0,
        },
        ...current,
      ]);
      toast.success("Akun staff berhasil dibuat.");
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
            Kelola staff
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Buat akun penjual, atur akses, dan pantau performa tim.
          </p>
        </div>
        <Button
          onClick={openCreate}
          size="sm"
          className="min-h-11 w-fit text-sm sm:min-h-9"
        >
          <CirclePlus className="size-4" />
          Tambah staff
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <Summary
          label="Total staff"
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
        <div className="flex flex-col gap-2.5 border-b border-line/80 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#ad9a8a]" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari nama, username, kontak..."
              className="min-h-11 rounded-lg pl-9 text-base sm:min-h-10 sm:text-sm"
              aria-label="Cari staff"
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
                  "inline-flex min-h-10 items-center justify-center rounded-full border px-3 text-xs font-semibold transition",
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

        {filtered.length > 0 ? (
          <>
            <div className="hidden grid-cols-[1.4fr_1.2fr_0.65fr_0.7fr_0.6fr_auto] gap-3 border-b border-line/70 bg-[#fffaf3] px-5 py-2 text-xs font-bold tracking-wide text-muted-foreground uppercase lg:grid">
              <span>Staff</span>
              <span>Kontak</span>
              <span>Status</span>
              <span>Shift</span>
              <span className="text-right">Omzet</span>
              <span className="w-12 text-right">Aksi</span>
            </div>
            <div className="divide-y divide-line/70">
              {filtered.map((member) => (
                <div
                  key={member.id}
                  className="flex flex-wrap items-center gap-3 px-4 py-3 transition hover:bg-[#fffaf3] sm:px-5 lg:grid lg:grid-cols-[1.4fr_1.2fr_0.65fr_0.7fr_0.6fr_auto] lg:gap-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5 lg:flex-none">
                    <Avatar name={member.name} size="md" tone="brand" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-ink">
                        {member.name}
                      </p>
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
                    <p className="font-semibold text-ink">
                      {member.totalShifts} shift
                    </p>
                    <p className="mt-0.5">
                      sejak {formatDate(member.createdAt, { year: undefined })}
                    </p>
                  </div>

                  <div className="hidden text-right lg:block">
                    <p className="text-sm font-bold text-ink">
                      {formatRupiah(member.totalSales)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">total omzet</p>
                  </div>

                  <div className="ml-auto flex items-center gap-1.5 lg:ml-0 lg:justify-end">
                    <Badge
                      tone={member.isActive ? "success" : "danger"}
                      className="lg:hidden"
                      dot
                    >
                      {member.isActive ? "Aktif" : "Nonaktif"}
                    </Badge>
                    <button
                      type="button"
                      onClick={() => openEdit(member)}
                      className="grid size-11 place-items-center rounded-lg border border-line bg-white text-muted-foreground transition hover:border-[#d8c5b4] hover:text-ink sm:size-8"
                      aria-label={`Edit ${member.name}`}
                    >
                      <Pencil className="size-3.5" />
                    </button>
                  </div>

                  <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed border-line/70 pt-2 text-xs lg:hidden">
                    <span className="text-muted-foreground">
                      {member.email ?? member.phone ?? "Kontak belum diisi"}
                    </span>
                    <span className="ml-auto font-semibold text-ink">
                      {member.totalShifts} shift · {formatRupiah(member.totalSales)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<UsersRound className="size-5" />}
              title="Tidak ada staff ditemukan"
              description={
                staff.length === 0
                  ? "Tambahkan akun staff pertama untuk mulai berjualan."
                  : "Coba ubah kata kunci atau filter status."
              }
              action={
                staff.length === 0 ? (
                  <Button
                    size="sm"
                    onClick={openCreate}
                    className="min-h-11 text-sm sm:min-h-9"
                  >
                    <CirclePlus className="size-3.5" />
                    Tambah staff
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
          Staff bisa masuk dengan username, email, atau nomor HP. Hanya admin
          yang dapat membuat akun, mengubah data, dan menonaktifkan akses.
          Total omzet dihitung dari shift yang sudah ditutup.
        </p>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editing ? "Edit akun staff" : "Tambah staff baru"}
        description={
          editing
            ? "Perbarui data atau atur status akses staff."
            : "Buat akun untuk penjual baru. Password bisa dibagikan setelah tersimpan."
        }
        size="md"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="staff-form"
              className="flex-1"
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
            label={editing ? "Password baru" : "Password awal"}
            htmlFor="staff-password"
            required={!editing}
            optional={Boolean(editing)}
            hint={
              editing
                ? "Biarkan kosong jika tidak ingin mengganti password."
                : "Minimal 6 karakter. Berikan ke staff untuk login pertama."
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
            <div className="flex items-center justify-between rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <div>
                <p className="text-sm font-semibold text-ink">
                  Akses akun aktif
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Nonaktifkan untuk membekukan akses segera. Shift yang masih
                  berjalan tetap terbuka dan bisa ditutup paksa dari halaman
                  detail shift.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.isActive}
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    isActive: !current.isActive,
                  }))
                }
                className={cn(
                  "relative h-6 w-11 rounded-full transition",
                  form.isActive ? "bg-leaf" : "bg-[#d9ccbe]",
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

          {editing ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <div>
                <p className="text-sm font-semibold text-ink">
                  Keluarkan dari semua perangkat
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Pakai jika HP hilang atau akun dipakai orang lain. Ganti
                  password juga otomatis mengeluarkan semua perangkat.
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
            Staff hanya bisa melihat shift miliknya sendiri. Admin tetap bisa
            memantau semua laporan.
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
