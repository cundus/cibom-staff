"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CirclePlus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import { PageHeader } from "@/components/ui/page-header";
import { apiRequest } from "@/lib/client-api";
import { formatDate, formatNumber, formatRupiah } from "@/lib/format";
import {
  KITCHEN_COST_CATEGORIES,
  KITCHEN_COST_LABELS,
  monthlyCost,
  type KitchenCostCategory,
} from "@/lib/kitchen-costs";
import { monthLabel } from "@/lib/period";
import type {
  KitchenCostRow,
  KitchenMenuRow,
  KitchenPricing,
} from "@/queries/kitchen-costs";

type Dialog =
  | { kind: "cost"; cost: KitchenCostRow | null; category: KitchenCostCategory }
  | { kind: "settings" }
  | { kind: "price"; menus: KitchenMenuRow[] };

export function KitchenCostManager({ pricing }: { pricing: KitchenPricing }) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const { costs, costPerPortion, menus, month } = pricing;
  const isStopped = (cost: KitchenCostRow) =>
    cost.total === 0 && !cost.rates.some((rate) => rate.startMonth > month);
  const stopped = costs.filter(isStopped);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Khusus owner"
        title="Biaya & harga dapur"
        description="Isi biaya dapur sebulan, lalu untung per menu. Modal per porsi dan harga ke gerobak dihitung sendiri."
      />

      <section className="card overflow-hidden">
        <div className="border-b border-line/80 p-4">
          <h2 className="font-display text-base font-bold text-ink">
            1. Biaya dapur sebulan
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Gaji karyawan gerobak jangan ditulis di sini, karena sudah ada di
            Uang harian & gaji.
          </p>
        </div>
        {KITCHEN_COST_CATEGORIES.map((category) => {
          const rows = costs.filter(
            (cost) => cost.category === category && !isStopped(cost),
          );
          return (
            <div key={category} className="border-b border-line/70 px-4 py-2">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-ink">
                  {KITCHEN_COST_LABELS[category]}
                </h3>
                <Button
                  size="sm"
                  variant="ghost"
                  className="min-h-11"
                  aria-label={`Tambah ${KITCHEN_COST_LABELS[category]}`}
                  onClick={() => setDialog({ kind: "cost", cost: null, category })}
                >
                  <CirclePlus className="size-4" />
                  Tambah
                </Button>
              </div>
              <ul>
                {rows.map((cost) => {
                  const next = cost.rates.findLast(
                    (rate) => rate.startMonth > month,
                  );
                  return (
                    <li key={cost.id}>
                      <button
                        type="button"
                        onClick={() => setDialog({ kind: "cost", cost, category })}
                        className="flex min-h-11 w-full items-center justify-between gap-3 py-1.5 text-left text-sm"
                      >
                        <span className="min-w-0">
                          <span className="block break-words text-ink">
                            {cost.name}
                          </span>
                          {cost.current && cost.current.dailyAmount > 0 ? (
                            <span className="block text-xs text-muted-foreground">
                              {formatRupiah(cost.current.dailyAmount)} ×{" "}
                              {cost.current.workDays} hari
                              {cost.current.monthlyAmount > 0
                                ? ` + ${formatRupiah(cost.current.monthlyAmount)}`
                                : ""}
                            </span>
                          ) : null}
                          {next ? (
                            <span className="block text-xs text-muted-foreground">
                              {formatRupiah(monthlyCost(next))} mulai{" "}
                              {monthLabel(next.startMonth)}
                            </span>
                          ) : null}
                        </span>
                        <span className="shrink-0 font-semibold text-ink">
                          {formatRupiah(cost.total)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        {stopped.length > 0 ? (
          <details className="border-b border-line/70 px-4">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-muted-foreground">
              Sudah berhenti ({stopped.length})
            </summary>
            {stopped.map((cost) => (
              <button
                key={cost.id}
                type="button"
                onClick={() =>
                  setDialog({ kind: "cost", cost, category: cost.category })
                }
                className="block min-h-11 w-full text-left text-sm text-ink"
              >
                {cost.name}
              </button>
            ))}
          </details>
        ) : null}
        <dl className="space-y-2 bg-[#fffaf3] p-4 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Total sebulan</dt>
            <dd className="font-bold text-ink">{formatRupiah(pricing.totalCost)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">
              Biaya sehari ({pricing.productionDays} hari produksi)
            </dt>
            <dd className="font-bold text-ink">{formatRupiah(pricing.dailyCost)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">
              Dibagi porsi sehari
              <span className="block text-xs">
                {pricing.manualPortions !== null
                  ? "Diisi sendiri"
                  : pricing.fromProduction
                    ? "Rata-rata Catat produksi 14 hari"
                    : "Rata-rata penjualan 14 hari"}
              </span>
            </dt>
            <dd className="flex items-center gap-1 font-bold text-ink">
              {formatNumber(pricing.dailyPortions)}
              <Button
                size="sm"
                variant="ghost"
                className="min-h-11"
                onClick={() => setDialog({ kind: "settings" })}
              >
                Ubah
              </Button>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-line/70 pt-2">
            <dt className="font-semibold text-ink">Biaya dapur per porsi</dt>
            <dd className="font-display text-xl font-bold text-brand">
              {costPerPortion === null ? "Isi porsi" : formatRupiah(costPerPortion)}
            </dd>
          </div>
        </dl>
      </section>

      <section className="card overflow-hidden">
        <div className="space-y-3 border-b border-line/80 p-4">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              2. Untung & harga ke gerobak
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Ketuk menu untuk mengisi untungnya. Harga tidak berubah sendiri
              walau modalnya naik.
            </p>
          </div>
          {costPerPortion !== null && menus.length > 0 ? (
            <Button
              variant="secondary"
              className="w-full sm:w-auto"
              onClick={() => setDialog({ kind: "price", menus })}
            >
              Isi untung yang sama untuk semua menu
            </Button>
          ) : null}
        </div>
        <ul className="divide-y divide-line/70">
          {menus.map((menu) => (
            <li key={menu.id}>
              <button
                type="button"
                disabled={menu.modal === null}
                onClick={() => setDialog({ kind: "price", menus: [menu] })}
                className="w-full px-4 py-3 text-left transition enabled:hover:bg-[#fffaf3]"
              >
                <MenuPrice menu={menu} costPerPortion={costPerPortion} />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-line/80 p-4">
          <h2 className="font-display text-base font-bold text-ink">
            3. Modal tiap hari produksi
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Dari Catat produksi 14 hari terakhir. Makin banyak porsi yang jadi,
            makin murah modalnya.
          </p>
        </div>
        {pricing.days.length > 0 ? (
          <ul className="divide-y divide-line/70">
            {pricing.days.map((row) => (
              <li
                key={row.day}
                className="flex items-start justify-between gap-3 px-4 py-3 text-sm"
              >
                <span className="min-w-0">
                  <span className="block font-semibold text-ink">
                    {formatDate(`${row.day}T12:00:00+07:00`)}
                  </span>
                  <span className="block text-xs leading-relaxed text-muted-foreground">
                    Bahan {formatRupiah(row.materialCost)} + dapur{" "}
                    {formatRupiah(row.kitchenCost)}, jadi{" "}
                    {formatNumber(row.portions)} porsi
                  </span>
                </span>
                <span className="shrink-0 font-bold text-ink">
                  {formatRupiah(row.modal)}/porsi
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            Belum ada produksi yang dicatat.
          </p>
        )}
      </section>

      <p className="text-sm leading-relaxed text-muted-foreground">
        Halaman ini untuk menghitung modal dan harga. Angkanya belum masuk
        laporan laba rugi.
      </p>

      {dialog?.kind === "cost" ? (
        <CostForm {...dialog} month={month} onClose={close} />
      ) : null}
      {dialog?.kind === "settings" ? (
        <SettingsForm pricing={pricing} onClose={close} />
      ) : null}
      {dialog?.kind === "price" ? (
        <PriceForm menus={dialog.menus} onClose={close} />
      ) : null}
    </div>
  );
}

function MenuPrice({
  menu,
  costPerPortion,
}: {
  menu: KitchenMenuRow;
  costPerPortion: number | null;
}) {
  const margin =
    menu.price === null || menu.modal === null ? null : menu.price - menu.modal;
  return (
    <span className="block space-y-1 text-sm">
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0 font-semibold break-words text-ink">
          {menu.name}
        </span>
        {menu.price === null ? (
          <Badge tone="warning">Untung belum diisi</Badge>
        ) : (
          <span className="shrink-0 font-bold text-ink">
            {formatRupiah(menu.price)}
          </span>
        )}
      </span>
      <span className="block text-xs leading-relaxed text-muted-foreground">
        Bahan {formatRupiah(menu.materialCost)} + dapur{" "}
        {costPerPortion === null ? "?" : formatRupiah(costPerPortion)}
        {menu.modal === null ? "" : ` = modal ${formatRupiah(menu.modal)}`}
        {margin === null ? "" : `, untung ${formatRupiah(margin)}`}
      </span>
      {menu.price === null ? null : (
        <span className="block text-xs text-muted-foreground">
          Gerobak jual {formatRupiah(menu.sellPrice)}, sisa{" "}
          {formatRupiah(menu.sellPrice - menu.price)} sebelum biaya gerobak
        </span>
      )}
      {menu.materialCost === 0 ? (
        <span className="block text-xs font-semibold text-berry">
          Harga bahannya belum ada, jadi modalnya terlalu kecil.
        </span>
      ) : null}
      {margin !== null && menu.margin !== null && margin < menu.margin ? (
        <span className="block text-xs font-semibold text-berry">
          Modal naik. Untung yang Anda mau {formatRupiah(menu.margin)}, sekarang{" "}
          {formatRupiah(margin)}.
        </span>
      ) : null}
      {menu.price !== null && menu.price >= menu.sellPrice ? (
        <span className="block text-xs font-semibold text-berry">
          Harga dapur tidak lebih murah dari harga jual, jadi gerobak pasti rugi.
        </span>
      ) : null}
    </span>
  );
}

/** Kirim satu isian, tampilkan kesalahannya, lalu muat ulang halaman. */
function useSave(onClose: () => void) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(
    path: string,
    method: "POST" | "PATCH",
    json: unknown,
    message: string,
  ) {
    if (saving) return;
    setSaving(true);
    setError(null);
    const result = await apiRequest(path, { method, json });
    setSaving(false);
    if (!result.ok) {
      setError(Object.values(result.fields ?? {})[0] ?? result.error);
      return;
    }
    toast.success(message);
    router.refresh();
    onClose();
  }
  return { saving, error, save };
}

function FormError({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="field-error">
      {children}
    </p>
  ) : null;
}

function CostForm({
  cost,
  category: initialCategory,
  month,
  onClose,
}: {
  cost: KitchenCostRow | null;
  category: KitchenCostCategory;
  month: string;
  onClose: () => void;
}) {
  const { saving, error, save } = useSave(onClose);
  const latest = cost?.current ?? cost?.rates[0];
  const [category, setCategory] = useState(initialCategory);
  const [name, setName] = useState(cost?.name ?? "");
  const [monthly, setMonthly] = useState(latest?.monthlyAmount ?? 0);
  const [daily, setDaily] = useState(latest?.dailyAmount ?? 0);
  const [workDays, setWorkDays] = useState(String(latest?.workDays || 30));
  const [startMonth, setStartMonth] = useState(month);
  const isWage = category === "GAJI";

  function submit(stop: boolean) {
    void save(
      "/api/admin/kitchen-costs",
      "POST",
      {
        id: cost?.id,
        category,
        name,
        monthlyAmount: stop ? 0 : monthly,
        dailyAmount: stop || !isWage ? 0 : daily,
        workDays: stop || !isWage ? 0 : Number(workDays) || 0,
        startMonth,
      },
      stop ? "Biaya dihentikan." : "Biaya dapur tersimpan.",
    );
  }

  return (
    <Modal
      open
      onClose={() => (saving ? undefined : onClose())}
      title={cost ? cost.name : `Tambah ${KITCHEN_COST_LABELS[category].toLowerCase()}`}
      size="sm"
    >
      <form
        id="kitchen-cost-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit(false);
        }}
        className="space-y-4"
      >
        <Field label="Jenis biaya" htmlFor="cost-category" required>
          <Select
            id="cost-category"
            value={category}
            onChange={(event) =>
              setCategory(event.target.value as KitchenCostCategory)
            }
          >
            {KITCHEN_COST_CATEGORIES.map((item) => (
              <option key={item} value={item}>
                {KITCHEN_COST_LABELS[item]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={isWage ? "Nama orang" : "Nama biaya"}
          htmlFor="cost-name"
          required
        >
          <Input
            id="cost-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            required
          />
        </Field>
        <Field
          label={isWage ? "Gaji bulanan" : "Biaya sebulan"}
          htmlFor="cost-monthly"
          hint={
            isWage
              ? "Isi 0 bila hanya dibayar harian."
              : "Bila dibayar setahun sekali, isi harganya dibagi 12."
          }
        >
          <MoneyInput id="cost-monthly" value={monthly} onValueChange={setMonthly} />
        </Field>
        {isWage ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Uang harian" htmlFor="cost-daily">
              <MoneyInput id="cost-daily" value={daily} onValueChange={setDaily} />
            </Field>
            <Field label="Hari kerja sebulan" htmlFor="cost-days">
              <Input
                id="cost-days"
                inputMode="numeric"
                value={workDays}
                onChange={(event) =>
                  setWorkDays(event.target.value.replace(/\D/g, ""))
                }
              />
            </Field>
          </div>
        ) : null}
        {isWage && daily > 0 ? (
          <p className="text-sm text-muted-foreground">
            Total sebulan{" "}
            <b className="text-ink">
              {formatRupiah(
                monthlyCost({
                  monthlyAmount: monthly,
                  dailyAmount: daily,
                  workDays: Number(workDays) || 0,
                }),
              )}
            </b>
          </p>
        ) : null}
        <Field
          label="Berlaku mulai bulan"
          htmlFor="cost-start"
          required
          hint="Bulan sebelumnya tetap memakai angka lama."
        >
          <Input
            id="cost-start"
            type="month"
            value={startMonth}
            onChange={(event) => setStartMonth(event.target.value)}
            required
          />
        </Field>
        <FormError>{error}</FormError>
        <Button type="submit" className="w-full" loading={saving}>
          Simpan
        </Button>
        {cost ? (
          <Button
            type="button"
            variant="ghost"
            className="w-full text-berry hover:bg-berry-soft"
            disabled={saving}
            onClick={() => submit(true)}
          >
            Biaya ini berhenti mulai bulan di atas
          </Button>
        ) : null}
      </form>
    </Modal>
  );
}

function SettingsForm({
  pricing,
  onClose,
}: {
  pricing: KitchenPricing;
  onClose: () => void;
}) {
  const { saving, error, save } = useSave(onClose);
  const [portions, setPortions] = useState(String(pricing.manualPortions ?? ""));
  const [days, setDays] = useState(String(pricing.productionDays));
  return (
    <Modal
      open
      onClose={() => (saving ? undefined : onClose())}
      title="Produksi sehari"
      size="sm"
    >
      <form
        id="kitchen-settings-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save(
            "/api/admin/kitchen-costs",
            "PATCH",
            {
              productionDays: Number(days) || 0,
              dailyPortions: portions ? Number(portions) : null,
            },
            "Pengaturan produksi tersimpan.",
          );
        }}
        className="space-y-4"
      >
        <Field
          label="Hari produksi sebulan"
          htmlFor="production-days"
          required
          hint="Biaya sebulan dibagi hari ini supaya jadi biaya sehari."
        >
          <Input
            id="production-days"
            inputMode="numeric"
            value={days}
            onChange={(event) => setDays(event.target.value.replace(/\D/g, ""))}
            required
          />
        </Field>
        <Field
          label="Porsi jadi sehari"
          htmlFor="portions"
          hint={`Kosongkan untuk otomatis, sekarang ${formatNumber(pricing.estimatedPortions)} porsi.`}
        >
          <Input
            id="portions"
            inputMode="numeric"
            value={portions}
            onChange={(event) =>
              setPortions(event.target.value.replace(/\D/g, ""))
            }
          />
        </Field>
        <FormError>{error}</FormError>
        <Button type="submit" className="w-full" loading={saving}>
          Simpan
        </Button>
      </form>
    </Modal>
  );
}

function PriceForm({
  menus,
  onClose,
}: {
  menus: KitchenMenuRow[];
  onClose: () => void;
}) {
  const { saving, error, save } = useSave(onClose);
  const single = menus.length === 1 ? menus[0] : null;
  const [margin, setMargin] = useState(single?.margin ?? 0);
  const repriced = menus.filter((menu) => menu.price !== null).length;
  return (
    <Modal
      open
      onClose={() => (saving ? undefined : onClose())}
      title={single ? single.name : "Untung semua menu"}
      size="sm"
    >
      <form
        id="kitchen-price-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save(
            "/api/admin/kitchen-prices",
            "POST",
            {
              margin,
              items: menus.map((menu) => ({
                productId: menu.id,
                modal: menu.modal,
              })),
            },
            single ? "Harga dapur tersimpan." : "Harga semua menu tersimpan.",
          );
        }}
        className="space-y-4"
      >
        <Field label="Untung per porsi" htmlFor="price-margin" required>
          <MoneyInput id="price-margin" value={margin} onValueChange={setMargin} />
        </Field>
        {single ? (
          <dl className="space-y-1.5 rounded-xl bg-canvas p-3 text-sm">
            {[
              ["Modal dapur", single.modal ?? 0],
              ["Harga ke gerobak", (single.modal ?? 0) + margin],
              ["Dijual gerobak", single.sellPrice],
            ].map(([label, amount]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-bold text-ink">
                  {formatRupiah(Number(amount))}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm leading-relaxed text-muted-foreground">
            Harga {menus.length} menu dihitung ulang dari modal sekarang.
            {repriced > 0
              ? ` ${repriced} menu yang sudah punya harga akan diganti.`
              : ""}
          </p>
        )}
        <FormError>{error}</FormError>
        <Button type="submit" className="w-full" loading={saving}>
          Simpan
        </Button>
      </form>
    </Modal>
  );
}
