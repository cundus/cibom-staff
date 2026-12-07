"use client";

import { useState } from "react";
import { CircleAlert, CirclePlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import { PRODUCT_CATEGORIES } from "@/lib/format";

type MasterRequestKind = "PRODUCT" | "BRANCH";

export type MasterRequestBusinessUnitOption = {
  id: string;
  code: string;
  name: string;
};

/**
 * Dialog staff untuk mengajukan produk/cabang baru ke Admin (H08). Staff tidak
 * punya `master:manage`, jadi record master baru hanya dibuat setelah disetujui.
 */
export function MasterRequestDialog({
  kind,
  label,
  businessUnits,
}: {
  kind: MasterRequestKind;
  label: string;
  businessUnits: MasterRequestBusinessUnitOption[];
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>(PRODUCT_CATEGORIES[0]);
  const [sellPrice, setSellPrice] = useState(0);
  const [address, setAddress] = useState("");
  const [businessUnitId, setBusinessUnitId] = useState("");
  const [note, setNote] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function defaultUnitId() {
    if (kind === "PRODUCT") return "";
    return (
      businessUnits.find((unit) => unit.code === "CIMOL")?.id ??
      businessUnits[0]?.id ??
      ""
    );
  }

  function reset() {
    setName("");
    setCategory(PRODUCT_CATEGORIES[0]);
    setSellPrice(0);
    setAddress("");
    setBusinessUnitId(defaultUnitId());
    setNote("");
    setFields({});
    setError(null);
  }

  async function submit() {
    if (saving) return;
    setError(null);
    setFields({});

    if (kind === "BRANCH" && !businessUnitId) {
      setFields({ businessUnitId: "Pilih unit usaha terlebih dahulu." });
      return;
    }

    setSaving(true);
    const result = await apiRequest("/api/master-requests", {
      method: "POST",
      json:
        kind === "PRODUCT"
          ? {
              type: "PRODUCT",
              name,
              category,
              sellPrice,
              businessUnitId: businessUnitId || null,
              note: note.trim() || undefined,
            }
          : {
              type: "BRANCH",
              name,
              address: address.trim() || undefined,
              businessUnitId,
              note: note.trim() || undefined,
            },
    });
    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    toast.success("Pengajuan terkirim ke Admin");
    reset();
    setOpen(false);
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-11 w-full text-sm sm:w-auto"
        onClick={() => {
          reset();
          setOpen(true);
        }}
      >
        <CirclePlus className="size-4" />
        {label}
      </Button>

      <Modal
        open={open}
        onClose={() => {
          if (!saving) setOpen(false);
        }}
        title={kind === "PRODUCT" ? "Ajukan produk baru" : "Ajukan cabang baru"}
        description={
          kind === "PRODUCT"
            ? "Isi perkiraan nama, kategori, dan harga. Admin akan memeriksa dan melengkapi HPP sebelum produk aktif."
            : "Isi nama dan alamat cabang. Admin akan memeriksa sebelum cabang dibuat."
        }
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setOpen(false)}
              disabled={saving}
            >
              Batal
            </Button>
            <Button
              className="flex-1"
              onClick={submit}
              loading={saving}
              disabled={saving}
            >
              Kirim pengajuan
            </Button>
          </div>
        }
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className="space-y-3.5"
        >
          <Field
            label={kind === "PRODUCT" ? "Nama produk" : "Nama cabang"}
            htmlFor={`request-${kind}-name`}
            required
            error={fields.name}
          >
            <Input
              id={`request-${kind}-name`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={kind === "PRODUCT" ? 80 : 60}
              placeholder={
                kind === "PRODUCT" ? "mis. Pisang Goreng Coklat" : "mis. Cabang Margonda"
              }
              autoFocus
            />
          </Field>

          <Field
            label="Unit usaha"
            htmlFor={`request-${kind}-unit`}
            required={kind === "BRANCH"}
            hint={
              kind === "PRODUCT"
                ? "Pilih Semua usaha untuk produk bersama lintas unit."
                : "Cabang wajib terikat ke satu unit usaha."
            }
            error={fields.businessUnitId}
          >
            <Select
              id={`request-${kind}-unit`}
              value={businessUnitId}
              onChange={(event) => setBusinessUnitId(event.target.value)}
              required={kind === "BRANCH"}
            >
              {kind === "PRODUCT" ? (
                <option value="">Semua usaha (produk bersama)</option>
              ) : (
                <option value="">Pilih unit usaha…</option>
              )}
              {businessUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </Select>
          </Field>

          {kind === "PRODUCT" ? (
            <>
              <Field
                label="Kategori"
                htmlFor="request-product-category"
                required
              >
                <Select
                  id="request-product-category"
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  {PRODUCT_CATEGORIES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Perkiraan harga jual"
                htmlFor="request-product-price"
                required
                error={fields.sellPrice}
                hint="Harga resmi & HPP akan ditentukan Admin saat menyetujui."
              >
                <MoneyInput
                  id="request-product-price"
                  value={sellPrice}
                  onValueChange={setSellPrice}
                />
              </Field>
            </>
          ) : (
            <Field
              label="Alamat cabang"
              htmlFor="request-branch-address"
              optional
              error={fields.address}
            >
              <Input
                id="request-branch-address"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                maxLength={160}
                placeholder="mis. Jl. Margonda Raya No. 12"
              />
            </Field>
          )}

          <Field
            label="Catatan untuk Admin"
            htmlFor="request-master-note"
            optional
            error={fields.note}
          >
            <Textarea
              id="request-master-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={300}
              placeholder="mis. Banyak pembeli menanyakan produk ini"
              className="min-h-[72px]"
            />
          </Field>

          {error ? (
            <p role="alert" className="flex items-start gap-1.5 text-sm text-berry">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </p>
          ) : null}
        </form>
      </Modal>
    </>
  );
}
