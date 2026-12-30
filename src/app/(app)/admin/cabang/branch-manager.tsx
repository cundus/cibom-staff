"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CircleAlert,
  CirclePlus,
  MapPin,
  Pencil,
  Search,
  Store,
  StoreIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import { cn, formatDate, formatRupiah } from "@/lib/format";
import type { BranchRow } from "@/queries";
import type { BusinessUnitListItem } from "@/queries/business-units";

type BranchForm = {
  name: string;
  address: string;
  businessUnitId: string;
  isActive: boolean;
  joinStaffIds: string[];
  openTime: string;
  closeTime: string;
};

type StaffOption = { id: string; name: string; username?: string };

type BranchResponse = {
  branch: {
    id: string;
    name: string;
    address: string | null;
    businessUnitId: string;
    isActive?: boolean;
    openTime?: string | null;
    closeTime?: string | null;
  };
};

const emptyForm: BranchForm = {
  name: "",
  address: "",
  businessUnitId: "",
  isActive: true,
  joinStaffIds: [],
  openTime: "",
  closeTime: "",
};

export function BranchManager({
  initialBranches,
  businessUnits,
  staffOptions,
}: {
  initialBranches: BranchRow[];
  businessUnits: BusinessUnitListItem[];
  /** Staff penjualan aktif yang bisa diizinkan bergabung ke shift. */
  staffOptions: StaffOption[];
}) {
  const router = useRouter();
  const [branches, setBranches] = useState(initialBranches);
  const [search, setSearch] = useState("");
  const [businessUnitFilter, setBusinessUnitFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">(
    "ALL",
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BranchRow | null>(null);
  const [form, setForm] = useState<BranchForm>(emptyForm);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeCount = branches.filter((branch) => branch.isActive).length;

  // Staff nonaktif yang masih terdaftar tetap tampil agar bisa dilepas.
  const joinChoices: StaffOption[] = [
    ...staffOptions,
    ...(editing?.joinStaff ?? []).filter(
      (person) => !staffOptions.some((option) => option.id === person.id),
    ),
  ];

  function toggleJoinStaff(id: string) {
    setForm((current) => ({
      ...current,
      joinStaffIds: current.joinStaffIds.includes(id)
        ? current.joinStaffIds.filter((item) => item !== id)
        : [...current.joinStaffIds, id],
    }));
  }

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return branches.filter((branch) => {
      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE" ? branch.isActive : !branch.isActive);
      const matchesUnit =
        businessUnitFilter === "ALL" ||
        branch.businessUnitId === businessUnitFilter;
      const matchesQuery =
        !query ||
        branch.name.toLowerCase().includes(query) ||
        branch.address?.toLowerCase().includes(query);
      return matchesStatus && matchesUnit && matchesQuery;
    });
  }, [branches, search, statusFilter, businessUnitFilter]);

  function openCreate() {
    setEditing(null);
    setForm({
      ...emptyForm,
      businessUnitId:
        businessUnits.find((unit) => unit.isActive)?.id ??
        businessUnits[0]?.id ??
        "",
    });
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  function openEdit(branch: BranchRow) {
    setEditing(branch);
    setForm({
      name: branch.name,
      address: branch.address ?? "",
      businessUnitId: branch.businessUnitId,
      isActive: branch.isActive,
      joinStaffIds: branch.joinStaff.map((person) => person.id),
      openTime: branch.openTime ?? "",
      closeTime: branch.closeTime ?? "",
    });
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFields({});

    if (!form.businessUnitId) {
      setFields({ businessUnitId: "Pilih unit usaha terlebih dahulu." });
      return;
    }

    if (Boolean(form.openTime) !== Boolean(form.closeTime)) {
      setFields({ hours: "Isi jam buka dan jam tutup, atau kosongkan keduanya." });
      return;
    }

    setSaving(true);
    const payload: Record<string, unknown> = {
      name: form.name,
      address: form.address.trim() || undefined,
      businessUnitId: form.businessUnitId,
    };
    if (editing) {
      payload.isActive = form.isActive;
      payload.joinStaffIds = form.joinStaffIds;
      payload.hours =
        form.openTime && form.closeTime
          ? { openTime: form.openTime, closeTime: form.closeTime }
          : null;
    }

    const result = editing
      ? await apiRequest<BranchResponse>(`/api/admin/branches/${editing.id}`, {
          method: "PATCH",
          json: payload,
        })
      : await apiRequest<BranchResponse>("/api/branches", {
          method: "POST",
          json: payload,
        });

    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    const saved = result.data.branch;
    const savedUnit = businessUnits.find(
      (unit) => unit.id === saved.businessUnitId,
    );
    if (editing) {
      setBranches((current) =>
        current.map((branch) =>
          branch.id === editing.id
            ? {
                ...branch,
                ...saved,
                isActive: saved.isActive ?? branch.isActive,
                address: saved.address,
                openTime: saved.openTime ?? null,
                closeTime: saved.closeTime ?? null,
                businessUnitName:
                  savedUnit?.name ?? branch.businessUnitName,
                businessUnitCode:
                  savedUnit?.code ?? branch.businessUnitCode,
                joinStaff: joinChoices
                  .filter((person) => form.joinStaffIds.includes(person.id))
                  .map(({ id, name }) => ({ id, name })),
              }
            : branch,
        ),
      );
      toast.success("Cabang diperbarui.");
    } else {
      setBranches((current) =>
        [...current, {
          ...saved,
          isActive: saved.isActive ?? true,
          businessUnitName: savedUnit?.name ?? "Unit usaha",
          businessUnitCode: savedUnit?.code ?? "",
          createdAt: new Date().toISOString(),
          createdByName: null,
          openTime: null,
          closeTime: null,
          hasPoint: false,
          totalShifts: 0,
          totalSales: 0,
          joinStaff: [],
        }].sort((a, b) => a.name.localeCompare(b.name)),
      );
      toast.success("Cabang baru ditambahkan.");
    }
    setModalOpen(false);
    router.refresh();
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <StoreIcon className="size-3.5" />
            Master cabang
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Cabang & gerobak
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Kelola lokasi gerobak yang dipakai staff saat membuka shift, lengkap
            dengan unit usahanya.
          </p>
        </div>
        <Button
          size="sm"
          onClick={openCreate}
          className="min-h-11 w-fit text-sm sm:min-h-9"
        >
          <CirclePlus className="size-4" />
          Tambah cabang
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <div className="card-flat flex items-center gap-2.5 p-3">
          <span className="grid size-8 place-items-center rounded-lg bg-[#f8f1e8] text-[#8d7662]">
            <Store className="size-4" />
          </span>
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Total cabang</p>
            <p className="font-display text-lg leading-tight font-bold text-ink">
              {branches.length}
            </p>
          </div>
        </div>
        <div className="card-flat flex items-center gap-2.5 p-3">
          <span className="grid size-8 place-items-center rounded-lg bg-leaf-soft text-leaf">
            <Store className="size-4" />
          </span>
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Aktif</p>
            <p className="font-display text-lg leading-tight font-bold text-ink">
              {activeCount}
            </p>
          </div>
        </div>
        <div className="card-flat flex items-center gap-2.5 p-3">
          <span className="grid size-8 place-items-center rounded-lg bg-sun-soft text-[#a77505]">
            <Store className="size-4" />
          </span>
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Nonaktif</p>
            <p className="font-display text-lg leading-tight font-bold text-ink">
              {branches.length - activeCount}
            </p>
          </div>
        </div>
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-2.5 border-b border-line/80 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#ad9a8a]" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari cabang atau lokasi..."
              className="min-h-11 rounded-lg pl-9 text-base sm:min-h-10 sm:text-sm"
              aria-label="Cari cabang"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Select
              value={businessUnitFilter}
              onChange={(event) => setBusinessUnitFilter(event.target.value)}
              className="min-h-10 w-[150px] rounded-lg text-xs"
              aria-label="Filter unit usaha"
            >
              <option value="ALL">Semua unit</option>
              {businessUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </Select>
            {(
              [
                { value: "ALL" as const, label: "Semua" },
                { value: "ACTIVE" as const, label: "Aktif" },
                { value: "INACTIVE" as const, label: "Nonaktif" },
              ] as const
            ).map((filter) => (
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
              {filtered.length} cabang
            </span>
          </div>
        </div>

        {filtered.length > 0 ? (
          <div className="grid gap-2.5 p-3.5 sm:grid-cols-2 sm:p-4 xl:grid-cols-3">
            {filtered.map((branch) => (
              <div
                key={branch.id}
                className="group flex flex-col rounded-2xl border border-line bg-white p-3.5 transition hover:border-[#d8c5b4] hover:shadow-sm"
              >
                <div className="flex items-start gap-2.5">
                  <span
                    className={cn(
                      "grid size-10 shrink-0 place-items-center rounded-xl",
                      branch.isActive
                        ? "bg-brand-soft text-brand-dark"
                        : "bg-[#f3ece4] text-[#a08c7b]",
                    )}
                  >
                    <Store className="size-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-1.5">
                      <p className="truncate text-sm font-bold text-ink">
                        {branch.name}
                      </p>
                      <Badge
                        tone={branch.isActive ? "success" : "danger"}
                        dot
                        className="shrink-0"
                      >
                        {branch.isActive ? "Aktif" : "Nonaktif"}
                      </Badge>
                    </div>
                    <div className="mt-1">
                      <Badge tone="brand" className="px-1.5 py-0.5 text-xs">
                        <Building2 className="size-3" />
                        {branch.businessUnitName ?? "Unit usaha"}
                      </Badge>
                    </div>
                    <p className="mt-1 flex items-start gap-1 text-xs leading-relaxed text-muted-foreground">
                      <MapPin className="mt-0.5 size-3 shrink-0" />
                      <span className="line-clamp-2">
                        {branch.address || "Belum ada keterangan lokasi"}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-[#fffaf3] px-2.5 py-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Shift</p>
                    <p className="mt-0.5 text-sm font-bold text-ink">
                      {branch.totalShifts}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">Omzet tercatat</p>
                    <p className="mt-0.5 text-sm font-bold text-ink">
                      {formatRupiah(branch.totalSales)}
                    </p>
                  </div>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
                  {branch.openTime && branch.closeTime
                    ? `Buka ${branch.openTime}, tutup ${branch.closeTime}`
                    : "Jam buka belum diisi"}
                  {" · "}
                  {branch.hasPoint ? "titik lokasi ada" : "titik lokasi belum ada"}
                </p>

                {branch.joinStaff.length > 0 ? (
                  <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
                    Boleh gabung shift:{" "}
                    <span className="font-semibold text-ink">
                      {branch.joinStaff.map((person) => person.name).join(", ")}
                    </span>
                  </p>
                ) : null}

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-line pt-2.5">
                  <span className="text-xs text-muted-foreground">
                    Dibuat {formatDate(branch.createdAt)}
                    {branch.createdByName
                      ? ` · ${branch.createdByName}`
                      : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEdit(branch)}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-sm font-semibold text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink sm:min-h-9"
                  >
                    <Pencil className="size-3" />
                    Edit
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<Store className="size-5" />}
              title="Tidak ada cabang ditemukan"
              description={
                branches.length === 0
                  ? "Tambahkan cabang pertama agar staff bisa membuka shift."
                  : "Coba ubah kata kunci atau filter status."
              }
              action={
                branches.length === 0 ? (
                  <Button
                    size="sm"
                    onClick={openCreate}
                    className="min-h-11 text-sm sm:min-h-9"
                  >
                    <CirclePlus className="size-3.5" />
                    Tambah cabang
                  </Button>
                ) : null
              }
            />
          </div>
        )}
      </section>

      <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-white px-4 py-3">
        <StoreIcon className="mt-0.5 size-4 shrink-0 text-brand" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Staff juga dapat menambahkan cabang baru langsung dari halaman buka
          shift jika lokasinya belum tersedia. Setelah dibuat, cabang akan
          muncul di master ini.
        </p>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editing ? "Edit cabang" : "Tambah cabang baru"}
        description={
          editing
            ? "Perbarui nama, lokasi, atau status cabang."
            : "Cabang akan langsung tersedia saat staff membuka shift."
        }
        size="sm"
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
            <Button type="submit" form="branch-form" className="flex-1" loading={saving}>
              {editing ? "Simpan" : "Tambah cabang"}
            </Button>
          </div>
        }
      >
        <form id="branch-form" onSubmit={submitForm} className="space-y-3.5">
          <Field
            label="Nama cabang"
            htmlFor="branch-name"
            required
            error={fields.name}
          >
            <Input
              id="branch-name"
              value={form.name}
              onChange={(event) =>
                setForm((current) => ({ ...current, name: event.target.value }))
              }
              placeholder="mis. Gerobak Alun-Alun"
              autoFocus
              maxLength={60}
            />
          </Field>
          <Field
            label="Unit usaha"
            htmlFor="branch-unit"
            required
            error={fields.businessUnitId}
          >
            <Select
              id="branch-unit"
              value={form.businessUnitId}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  businessUnitId: event.target.value,
                }))
              }
              required
            >
              <option value="">Pilih unit usaha…</option>
              {businessUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                  {unit.isActive ? "" : " (nonaktif)"}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Keterangan lokasi"
            htmlFor="branch-address"
            optional
            error={fields.address}
          >
            <Textarea
              id="branch-address"
              value={form.address}
              onChange={(event) =>
                setForm((current) => ({ ...current, address: event.target.value }))
              }
              placeholder="Patokan lokasi agar staff mudah menemukan gerobak"
              maxLength={160}
              className="min-h-[72px]"
            />
          </Field>

          {editing ? (
            <div>
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Jam buka" htmlFor="branch-open-time" optional>
                  <Input
                    id="branch-open-time"
                    type="time"
                    value={form.openTime}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        openTime: event.target.value,
                      }))
                    }
                  />
                </Field>
                <Field label="Jam tutup" htmlFor="branch-close-time" optional>
                  <Input
                    id="branch-close-time"
                    type="time"
                    value={form.closeTime}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        closeTime: event.target.value,
                      }))
                    }
                  />
                </Field>
              </div>
              {fields.hours || fields["hours.closeTime"] ? (
                <p className="field-error">
                  {fields.hours ?? fields["hours.closeTime"]}
                </p>
              ) : (
                <p className="field-hint">
                  Dipakai untuk menandai staff yang terlambat atau pulang lebih
                  awal. Shift tetap bisa dibuka kapan saja. Toleransi terlambat
                  diatur di Jadwal cabang.
                </p>
              )}
            </div>
          ) : null}

          {editing ? (
            <fieldset className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <legend className="sr-only">Boleh bergabung shift</legend>
              <p className="text-sm font-semibold text-ink">
                Boleh bergabung shift
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                Untuk cabang yang dijaga berdua, centang semua orang yang
                bertugas di sini. Siapa pun yang lebih dulu membuka, temannya
                bisa bergabung. Kosongkan bila cabang dijaga satu orang.
              </p>
              {joinChoices.length > 0 ? (
                <div className="mt-2 max-h-52 divide-y divide-line/70 overflow-y-auto">
                  {joinChoices.map((person) => (
                    <label
                      key={person.id}
                      className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-ink"
                    >
                      <input
                        type="checkbox"
                        checked={form.joinStaffIds.includes(person.id)}
                        onChange={() => toggleJoinStaff(person.id)}
                        className="size-5 shrink-0 accent-[#c05621]"
                      />
                      <span className="min-w-0 truncate font-semibold">
                        {person.name}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {person.username ? `@${person.username}` : "nonaktif"}
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">
                  Belum ada akun staff penjualan yang aktif.
                </p>
              )}
              {fields.joinStaffIds ? (
                <p className="field-error">{fields.joinStaffIds}</p>
              ) : null}
            </fieldset>
          ) : null}

          {editing ? (
            <div className="flex items-center justify-between rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <div>
                <p className="text-sm font-semibold text-ink">
                  Cabang aktif
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Nonaktifkan bila gerobak sudah tidak dipakai.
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

          {error ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-xs leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}
        </form>
      </Modal>
    </div>
  );
}
