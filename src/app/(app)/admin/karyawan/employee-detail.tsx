"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, Maximize2, Trash2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import {
  ACCOUNT_MATCH_LABELS,
  EMERGENCY_RELATIONS,
  GENDERS,
  MARITAL_STATUSES,
  accountMatchFields,
} from "@/lib/employees";
import { cn, formatDate } from "@/lib/format";
import { formatPhone } from "@/lib/normalize";
import { proofFileUrl } from "@/lib/proof-image";
import type { EmployeeRow, LinkableAccount } from "@/queries/employees";

const longDate = (dateKey: string) =>
  formatDate(`${dateKey}T12:00:00+07:00`, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

export function EmployeePhoto({
  employee,
  className,
}: {
  employee: EmployeeRow;
  className: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={proofFileUrl(employee.photoKey)}
      alt={`Foto ${employee.fullName}`}
      loading="lazy"
      className={cn(
        "shrink-0 rounded-xl border border-line bg-[#f7efe6] object-cover",
        className,
      )}
    />
  );
}

export function EmployeeDetail({
  employee,
  freeAccounts,
  onClose,
}: {
  employee: EmployeeRow;
  freeAccounts: LinkableAccount[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [accountId, setAccountId] = useState("");
  const [photoOpen, setPhotoOpen] = useState(false);

  const person = {
    name: employee.fullName,
    email: employee.email,
    phone: employee.phone,
  };
  const suggestions = freeAccounts
    .map((account) => ({
      account,
      fields: accountMatchFields(person, account),
    }))
    .filter(({ fields }) => fields.length > 0)
    .sort((a, b) => b.fields.length - a.fields.length);

  async function send(
    init: Parameters<typeof apiRequest>[1],
    success: string,
  ) {
    setBusy(true);
    setError(null);
    const result = await apiRequest(
      `/api/admin/employees/${employee.id}`,
      init,
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    toast.success(success);
    router.refresh();
    return true;
  }

  const link = (userId: string | null) =>
    send(
      { method: "PATCH", json: { userId } },
      userId ? "Akun sudah ditautkan." : "Tautan akun dilepas.",
    );

  async function remove() {
    if (await send({ method: "DELETE" }, "Data karyawan dihapus.")) onClose();
  }

  const details: [string, string][] = [
    ["NIK", employee.nik],
    ["Tanggal lahir", longDate(employee.birthDate)],
    ["Jenis kelamin", GENDERS[employee.gender]],
    ["Status menikah", MARITAL_STATUSES[employee.maritalStatus]],
    ["Alamat rumah", employee.address],
    ["Nomor HP", formatPhone(employee.phone)],
    ["Email", employee.email],
    ["Bergabung dengan CIBOM", longDate(employee.joinedOn)],
    [
      "Kontak darurat",
      `${employee.emergencyName} (${EMERGENCY_RELATIONS[employee.emergencyRelation]}) · ${formatPhone(employee.emergencyPhone)}`,
    ],
    ["Rekening", `${employee.bankName} · ${employee.bankAccountNumber}`],
    ["Mengaku sudah punya akun", employee.hasAccount ? "Ya" : "Tidak"],
    ["Data dikirim", formatDate(employee.createdAt)],
  ];

  return (
    <Modal
      open
      // Esc juga sampai ke modal ini; saat foto besar terbuka, tutup fotonya saja.
      onClose={() => (photoOpen ? setPhotoOpen(false) : onClose())}
      title={employee.fullName}
    >
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => setPhotoOpen(true)}
          aria-label={`Lihat foto ${employee.fullName} ukuran penuh`}
          className="group relative mx-auto block w-44 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <EmployeePhoto employee={employee} className="block aspect-square w-44" />
          <span className="absolute right-2 bottom-2 grid size-8 place-items-center rounded-full bg-espresso/60 text-white transition group-hover:bg-espresso/80">
            <Maximize2 className="size-4" />
          </span>
        </button>
        <Modal
          open={photoOpen}
          onClose={() => setPhotoOpen(false)}
          title={`Foto ${employee.fullName}`}
          size="lg"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={proofFileUrl(employee.photoKey)}
            alt={`Foto ${employee.fullName}`}
            className="mx-auto max-h-[75dvh] w-auto max-w-full rounded-xl object-contain"
          />
        </Modal>

        <section className="rounded-2xl border border-line bg-[#fffaf3] p-3.5">
          <h3 className="text-sm font-bold text-ink">Akun aplikasi</h3>
          {employee.account ? (
            <div className="mt-2 flex items-center justify-between gap-3">
              <AccountName account={employee.account} />
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => link(null)}
              >
                <Unlink className="size-3.5" />
                Lepas
              </Button>
            </div>
          ) : (
            <div className="mt-2 space-y-3">
              {suggestions.map(({ account, fields }) => (
                <div
                  key={account.id}
                  className="flex items-center justify-between gap-3"
                >
                  <AccountName
                    account={account}
                    note={fields
                      .map((field) => ACCOUNT_MATCH_LABELS[field])
                      .join(", ")}
                  />
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => link(account.id)}
                  >
                    <Link2 className="size-3.5" />
                    Tautkan
                  </Button>
                </div>
              ))}
              {suggestions.length === 0 ? (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {employee.hasAccount
                    ? "Mengaku sudah punya akun, tetapi tidak ada nama, nomor HP, atau email yang cocok. Pilih sendiri bila tahu akunnya."
                    : "Belum punya akun, dan tidak ada akun yang cocok."}
                </p>
              ) : null}
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <Select
                    value={accountId}
                    onChange={(event) => setAccountId(event.target.value)}
                    aria-label="Pilih akun lain"
                  >
                    <option value="">Pilih akun lain</option>
                    {freeAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} (@{account.username})
                      </option>
                    ))}
                  </Select>
                </div>
                <Button
                  variant="secondary"
                  disabled={busy || !accountId}
                  onClick={() => link(accountId)}
                >
                  Tautkan
                </Button>
              </div>
            </div>
          )}
        </section>

        <dl className="divide-y divide-line/70">
          {details.map(([label, value]) => (
            <div key={label} className="py-2.5">
              <dt className="text-xs font-semibold text-muted-foreground">
                {label}
              </dt>
              <dd className="mt-0.5 text-sm break-words whitespace-pre-line text-ink">
                {value}
              </dd>
            </div>
          ))}
        </dl>

        {error ? (
          <p role="alert" className="text-sm font-semibold text-berry">
            {error}
          </p>
        ) : null}

        {confirmDelete ? (
          <div className="rounded-2xl border border-berry/20 bg-berry-soft p-3.5">
            <p className="text-sm leading-relaxed text-berry">
              Data dan foto {employee.fullName} akan dihapus permanen. Setelah
              itu formnya bisa diisi ulang. Akun aplikasinya tidak ikut
              terhapus.
            </p>
            <div className="mt-3 flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                disabled={busy}
                onClick={() => setConfirmDelete(false)}
              >
                Batal
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                loading={busy}
                onClick={remove}
              >
                Hapus data
              </Button>
            </div>
          </div>
        ) : (
          <Button
            variant="ghost"
            className="w-full text-berry"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 className="size-4" />
            Hapus supaya bisa diisi ulang
          </Button>
        )}
      </div>
    </Modal>
  );
}

function AccountName({
  account,
  note,
}: {
  account: { name: string; username: string };
  note?: string;
}) {
  return (
    <p className="min-w-0 text-sm text-ink">
      {account.name}{" "}
      <span className="text-muted-foreground">@{account.username}</span>
      {note ? (
        <span className="block text-xs text-muted-foreground">{note}</span>
      ) : null}
    </p>
  );
}
