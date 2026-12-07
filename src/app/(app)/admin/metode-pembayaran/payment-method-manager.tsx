"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Banknote,
  Camera,
  CreditCard,
  Hash,
  Info,
  Pencil,
  Percent,
  Plus,
  QrCode,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { apiRequest } from "@/lib/client-api";
import {
  bpsToPercent,
  formatFeePercent,
  PAYMENT_METHOD_KIND_LABELS,
  percentToBps,
} from "@/lib/payment-method";
import type { PaymentMethodListItem } from "@/queries/payment-methods";

type FormState = {
  code: string;
  name: string;
  kind: "CASH" | "NON_CASH";
  requireProofPhoto: boolean;
  requireReference: boolean;
  accountInfo: string;
  feePercent: string;
  sortOrder: string;
  isActive: boolean;
};

const EMPTY_FORM: FormState = {
  code: "",
  name: "",
  kind: "NON_CASH",
  requireProofPhoto: true,
  requireReference: false,
  accountInfo: "",
  feePercent: "0",
  sortOrder: "10",
  isActive: true,
};

export function PaymentMethodManager({
  initialMethods,
}: {
  initialMethods: PaymentMethodListItem[];
}) {
  const router = useRouter();
  const [methods, setMethods] = useState(initialMethods);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PaymentMethodListItem | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const activeCount = methods.filter((m) => m.isActive).length;
  const nonCashCount = methods.filter((m) => m.kind === "NON_CASH").length;
  const requirePhotoCount = methods.filter(
    (m) => m.kind === "NON_CASH" && m.requireProofPhoto,
  ).length;

  function openCreate() {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      sortOrder: String(methods.length),
    });
    setError(null);
    setFieldErrors({});
    setModalOpen(true);
  }

  function openEdit(item: PaymentMethodListItem) {
    setEditing(item);
    setForm({
      code: item.code,
      name: item.name,
      kind: item.kind,
      requireProofPhoto: item.requireProofPhoto,
      requireReference: item.requireReference,
      accountInfo: item.accountInfo ?? "",
      feePercent: String(bpsToPercent(item.feePercentBps)),
      sortOrder: String(item.sortOrder),
      isActive: item.isActive,
    });
    setError(null);
    setFieldErrors({});
    setModalOpen(true);
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});

    const parsedFee = Number(form.feePercent.replace(",", "."));
    if (!Number.isFinite(parsedFee) || parsedFee < 0 || parsedFee > 100) {
      setFieldErrors({
        feePercentBps: "Masukkan persentase antara 0 sampai 100",
      });
      return;
    }

    const parsedSort = Number.parseInt(form.sortOrder, 10);
    if (!Number.isInteger(parsedSort) || parsedSort < 0) {
      setFieldErrors({ sortOrder: "Urutan tampil harus 0 atau lebih" });
      return;
    }

    const payload = {
      code: form.code.trim(),
      name: form.name.trim(),
      kind: form.kind,
      requireProofPhoto:
        form.kind === "CASH" ? false : form.requireProofPhoto,
      requireReference: form.kind === "CASH" ? false : form.requireReference,
      accountInfo: form.accountInfo.trim() || null,
      feePercentBps: percentToBps(parsedFee),
      sortOrder: parsedSort,
      isActive: form.isActive,
    };

    setSaving(true);
    const result = await apiRequest<{ method: PaymentMethodListItem }>(
      editing
        ? `/api/admin/payment-methods/${editing.id}`
        : "/api/admin/payment-methods",
      {
        method: editing ? "PATCH" : "POST",
        json: payload,
      },
    );
    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      if (result.fields) setFieldErrors(result.fields);
      return;
    }

    const saved = result.data.method;
    setMethods((current) => {
      const next = editing
        ? current.map((item) =>
            item.id === saved.id
              ? { ...item, ...saved }
              : item,
          )
        : [
            ...current,
            {
              ...saved,
              transactionCount: 0,
            },
          ];
      return [...next].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
      );
    });

    toast.success(
      editing
        ? `Metode "${saved.name}" diperbarui.`
        : `Metode "${saved.name}" ditambahkan.`,
    );
    setModalOpen(false);
    router.refresh();
  }

  async function toggleActive(item: PaymentMethodListItem) {
    const result = await apiRequest<{ method: PaymentMethodListItem }>(
      `/api/admin/payment-methods/${item.id}`,
      {
        method: "PATCH",
        json: { isActive: !item.isActive },
      },
    );
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setMethods((current) =>
      current.map((row) =>
        row.id === item.id ? { ...row, isActive: !item.isActive } : row,
      ),
    );
    toast.success(
      !item.isActive
        ? `Metode "${item.name}" diaktifkan.`
        : `Metode "${item.name}" dinonaktifkan.`,
    );
    router.refresh();
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Data master"
        title="Metode pembayaran"
        description="Kelola metode pembayaran yang tampil di POS kasir, aturan wajib foto bukti/referensi, info rekening, serta biaya admin (MDR)."
        actions={
          <Button onClick={openCreate}>
            <Plus className="size-4" />
            Tambah metode
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Total metode"
          value={String(methods.length)}
          hint="Terdaftar di master"
          icon={<CreditCard className="size-4" />}
        />
        <StatCard
          label="Aktif di POS"
          value={String(activeCount)}
          hint="Bisa dipilih kasir"
          icon={<Banknote className="size-4" />}
        />
        <StatCard
          label="Non-tunai"
          value={String(nonCashCount)}
          hint="Masuk rekonsiliasi mutasi"
          icon={<QrCode className="size-4" />}
        />
        <StatCard
          label="Wajib foto bukti"
          value={String(requirePhotoCount)}
          hint="Foto wajib saat checkout"
          icon={<Camera className="size-4" />}
        />
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-line/80 px-4 py-3.5 sm:px-5">
          <h2 className="font-display text-base font-bold text-ink">
            Daftar metode pembayaran
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Urutan di bawah menentukan urutan tombol pembayaran di layar POS
            kasir.
          </p>
        </div>

        {methods.length > 0 ? (
          <div className="divide-y divide-line/70">
            {methods.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex size-7 items-center justify-center rounded-lg bg-[#f6efe6] text-xs font-bold text-ink">
                      #{item.sortOrder}
                    </span>
                    <p className="font-display text-base font-bold text-ink">
                      {item.name}
                    </p>
                    <Badge tone="outline" className="font-mono text-xs">
                      {item.code}
                    </Badge>
                    <Badge
                      tone={item.kind === "CASH" ? "success" : "brand"}
                    >
                      {PAYMENT_METHOD_KIND_LABELS[item.kind]}
                    </Badge>
                    {item.isSystem ? (
                      <Badge tone="neutral">Bawaan</Badge>
                    ) : null}
                    {!item.isActive ? (
                      <Badge tone="danger">Nonaktif</Badge>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {item.kind === "NON_CASH" ? (
                      <>
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#fffaf3] px-2 py-0.5 border border-line">
                          <Camera className="size-3 text-brand" />
                          {item.requireProofPhoto
                            ? "Foto bukti wajib"
                            : "Foto bukti opsional"}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#fffaf3] px-2 py-0.5 border border-line">
                          <Hash className="size-3 text-brand" />
                          {item.requireReference
                            ? "No. referensi wajib"
                            : "No. referensi opsional"}
                        </span>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#fffaf3] px-2 py-0.5 border border-line">
                        <Banknote className="size-3 text-leaf" />
                        Masuk kas laci & kewajiban setor tunai
                      </span>
                    )}
                    {item.feePercentBps > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sun-soft px-2 py-0.5 font-semibold text-[#8a6107]">
                        <Percent className="size-3" />
                        MDR / biaya {formatFeePercent(item.feePercentBps)}
                      </span>
                    ) : null}
                    <span>· {item.transactionCount} transaksi</span>
                  </div>

                  {item.accountInfo ? (
                    <p className="flex items-start gap-1.5 text-xs text-ink/80">
                      <Info className="mt-0.5 size-3.5 shrink-0 text-brand" />
                      <span className="whitespace-pre-line">
                        {item.accountInfo}
                      </span>
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => openEdit(item)}
                  >
                    <Pencil className="size-3.5" />
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void toggleActive(item)}
                    className={
                      item.isActive
                        ? "text-muted-foreground hover:bg-berry-soft hover:text-berry"
                        : "text-leaf hover:bg-leaf-soft"
                    }
                  >
                    {item.isActive ? "Nonaktifkan" : "Aktifkan"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-6">
            <EmptyState
              icon={<CreditCard className="size-5" />}
              title="Belum ada metode pembayaran"
              description="Tambahkan metode pembayaran pertama agar kasir bisa mencatat transaksi."
              action={
                <Button onClick={openCreate}>
                  <Plus className="size-4" />
                  Tambah metode
                </Button>
              }
            />
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? "Edit metode pembayaran" : "Tambah metode pembayaran"}
        description={
          editing
            ? `Perbarui pengaturan untuk ${editing.name}. Transaksi lama tetap menyimpan snapshot sebelumnya.`
            : "Metode aktif akan langsung muncul sebagai pilihan di POS kasir."
        }
        size="md"
        footer={
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="payment-method-form"
              className="flex-1"
              loading={saving}
            >
              {editing ? "Simpan perubahan" : "Tambah metode"}
            </Button>
          </div>
        }
      >
        <form
          id="payment-method-form"
          onSubmit={submitForm}
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Nama metode"
              htmlFor="pm-name"
              required
              error={fieldErrors.name}
            >
              <Input
                id="pm-name"
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                placeholder="mis. Transfer BCA / GoFood"
                maxLength={60}
                required
              />
            </Field>
            <Field
              label="Kode unik"
              htmlFor="pm-code"
              required
              hint={
                editing?.isSystem
                  ? "Kode metode bawaan terkunci."
                  : "Huruf kapital, angka, atau _."
              }
              error={fieldErrors.code}
            >
              <Input
                id="pm-code"
                value={form.code}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    code: e.target.value.toUpperCase(),
                  }))
                }
                placeholder="mis. TRANSFER_BCA"
                maxLength={32}
                disabled={Boolean(editing?.isSystem)}
                required
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field
              label="Tipe aliran kas"
              htmlFor="pm-kind"
              error={fieldErrors.kind}
            >
              <Select
                id="pm-kind"
                value={form.kind}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    kind: e.target.value as "CASH" | "NON_CASH",
                  }))
                }
                disabled={Boolean(editing?.isSystem)}
              >
                <option value="NON_CASH">Non-tunai (Rekonsiliasi)</option>
                <option value="CASH">Tunai (Kas laci)</option>
              </Select>
            </Field>
            <Field
              label="Biaya admin / MDR (%)"
              htmlFor="pm-fee"
              hint="Mis. 0.7 atau 20"
              error={fieldErrors.feePercentBps}
            >
              <Input
                id="pm-fee"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={form.feePercent}
                onChange={(e) =>
                  setForm((f) => ({ ...f, feePercent: e.target.value }))
                }
              />
            </Field>
            <Field
              label="Urutan tampil"
              htmlFor="pm-sort"
              error={fieldErrors.sortOrder}
            >
              <Input
                id="pm-sort"
                type="number"
                min="0"
                max="9999"
                value={form.sortOrder}
                onChange={(e) =>
                  setForm((f) => ({ ...f, sortOrder: e.target.value }))
                }
              />
            </Field>
          </div>

          {form.kind === "NON_CASH" ? (
            <div className="space-y-2.5 rounded-2xl border border-line bg-[#fffaf3] p-3.5">
              <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                Validasi bukti saat checkout POS
              </p>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={form.requireProofPhoto}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      requireProofPhoto: e.target.checked,
                    }))
                  }
                  className="mt-0.5 size-4 accent-brand"
                />
                <span>
                  <span className="block font-semibold text-ink">
                    Wajib foto bukti pembayaran
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Kasir harus mengunggah screenshot/foto bukti bayar sebelum
                    transaksi selesai.
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={form.requireReference}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      requireReference: e.target.checked,
                    }))
                  }
                  className="mt-0.5 size-4 accent-brand"
                />
                <span>
                  <span className="block font-semibold text-ink">
                    Wajib nomor referensi / RRN
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Kasir wajib mengisi nomor referensi/order ID untuk memudahkan
                    rekonsiliasi mutasi.
                  </span>
                </span>
              </label>
            </div>
          ) : null}

          <Field
            label="Info rekening / instruksi bayar di POS"
            htmlFor="pm-account"
            optional
            hint="Ditampilkan di layar checkout saat kasir memilih metode ini."
            error={fieldErrors.accountInfo}
          >
            <Textarea
              id="pm-account"
              value={form.accountInfo}
              onChange={(e) =>
                setForm((f) => ({ ...f, accountInfo: e.target.value }))
              }
              placeholder="Contoh: BCA 1234567890 a.n. CIBOM Nusantara"
              rows={2}
              maxLength={300}
            />
          </Field>

          <label className="flex cursor-pointer items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) =>
                setForm((f) => ({ ...f, isActive: e.target.checked }))
              }
              className="size-4 accent-brand"
            />
            <span className="font-semibold text-ink">
              Aktif dan tampil di POS kasir
            </span>
          </label>

          {error ? (
            <p className="rounded-xl bg-berry-soft px-3 py-2 text-sm text-berry">
              {error}
            </p>
          ) : null}
        </form>
      </Modal>
    </div>
  );
}
