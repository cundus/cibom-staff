"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Check,
  CheckCircle2,
  ChevronLeft,
  CircleAlert,
  Cookie,
  Minus,
  Plus,
  Search,
  Sparkles,
  Store,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import {
  categoryMeta,
  formatNumber,
  formatRupiah,
  PRODUCT_CATEGORIES,
} from "@/lib/format";
import { cn } from "@/lib/format";

type BranchOption = {
  id: string;
  name: string;
  address: string | null;
};

type ProductOption = {
  id: string;
  name: string;
  category: string;
  sellPrice: number;
};

type DraftItem = {
  productId: string;
  name: string;
  category: string;
  unitPrice: number;
  openingStock: number;
};

type OpenShiftFormProps = {
  branches: BranchOption[];
  products: ProductOption[];
};

const steps = [
  { id: 1, title: "Cabang", subtitle: "Tempat jualan" },
  { id: 2, title: "Modal kas", subtitle: "Uang kembalian" },
  { id: 3, title: "Stok", subtitle: "Barang hari ini" },
];

export function OpenShiftForm({ branches, products }: OpenShiftFormProps) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [branchId, setBranchId] = useState(
    branches.length === 1 ? branches[0].id : "",
  );
  const [branchList, setBranchList] = useState(branches);
  const [openingCash, setOpeningCash] = useState(0);
  const [items, setItems] = useState<DraftItem[]>([]);
  const [search, setSearch] = useState("");
  const [productList, setProductList] = useState(products);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [branchFormOpen, setBranchFormOpen] = useState(false);
  const [branchName, setBranchName] = useState("");
  const [branchAddress, setBranchAddress] = useState("");
  const [branchSaving, setBranchSaving] = useState(false);
  const [branchError, setBranchError] = useState<string | null>(null);

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [newProductName, setNewProductName] = useState("");
  const [newProductCategory, setNewProductCategory] = useState<string>("Gorengan");
  const [newProductPrice, setNewProductPrice] = useState(0);
  const [productSaving, setProductSaving] = useState(false);
  const [productError, setProductError] = useState<string | null>(null);
  const [productFields, setProductFields] = useState<Record<string, string>>({});

  const selectedBranch = branchList.find((branch) => branch.id === branchId);
  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return productList;
    return productList.filter(
      (product) =>
        product.name.toLowerCase().includes(query) ||
        product.category.toLowerCase().includes(query),
    );
  }, [productList, search]);

  const totalStock = items.reduce((sum, item) => sum + item.openingStock, 0);
  const stockValue = items.reduce(
    (sum, item) => sum + item.openingStock * item.unitPrice,
    0,
  );
  const selectedIds = new Set(items.map((item) => item.productId));

  function toggleProduct(product: ProductOption) {
    setItems((current) => {
      const existing = current.find((item) => item.productId === product.id);
      if (existing) {
        return current.filter((item) => item.productId !== product.id);
      }
      return [
        ...current,
        {
          productId: product.id,
          name: product.name,
          category: product.category,
          unitPrice: product.sellPrice,
          openingStock: 10,
        },
      ];
    });
  }

  function updateItem(productId: string, patch: Partial<DraftItem>) {
    setItems((current) =>
      current.map((item) =>
        item.productId === productId ? { ...item, ...patch } : item,
      ),
    );
  }

  function goNext() {
    setSubmitError(null);
    if (step === 1 && !branchId) {
      toast.error("Pilih cabang dulu, ya.");
      return;
    }
    if (step === 2 && openingCash < 0) {
      toast.error("Modal kas tidak boleh minus.");
      return;
    }
    if (step === 3) {
      if (items.length === 0) {
        toast.error("Tambahkan minimal satu produk untuk dijual.");
        return;
      }
      if (
        items.some(
          (item) =>
            item.unitPrice < 100 || item.openingStock < 1 || item.unitPrice > 10_000_000,
        )
      ) {
        toast.error("Periksa harga jual dan stok setiap produk.");
        return;
      }
      void submitShift();
      return;
    }
    setStep((current) => Math.min(3, current + 1));
  }

  async function submitShift() {
    if (!branchId || submitting) return;
    setSubmitting(true);
    setSubmitError(null);

    const result = await apiRequest<{ shiftId: string }>("/api/shifts", {
      method: "POST",
      json: {
        branchId,
        openingCash,
        items: items.map((item) => ({
          productId: item.productId,
          unitPrice: item.unitPrice,
          openingStock: item.openingStock,
        })),
      },
    });

    if (!result.ok) {
      setSubmitError(result.error);
      toast.error(result.error);
      setSubmitting(false);
      return;
    }

    toast.success("Shift dibuka. Selamat jualan!");
    router.replace("/shift/pos");
    router.refresh();
  }

  async function handleAddBranch(event: React.FormEvent) {
    event.preventDefault();
    setBranchError(null);
    if (branchName.trim().length < 2) {
      setBranchError("Nama cabang minimal 2 karakter.");
      return;
    }

    setBranchSaving(true);
    const result = await apiRequest<{ branch: BranchOption }>("/api/branches", {
      method: "POST",
      json: { name: branchName.trim(), address: branchAddress.trim() || undefined },
    });
    setBranchSaving(false);

    if (!result.ok) {
      setBranchError(result.error);
      return;
    }

    setBranchList((current) =>
      [...current, result.data.branch].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    );
    setBranchId(result.data.branch.id);
    setBranchName("");
    setBranchAddress("");
    setBranchFormOpen(false);
    toast.success("Cabang baru ditambahkan.");
  }

  async function handleAddProduct(event: React.FormEvent) {
    event.preventDefault();
    setProductError(null);
    setProductFields({});

    if (newProductName.trim().length < 2) {
      setProductFields({ name: "Nama produk minimal 2 karakter." });
      return;
    }
    if (newProductPrice < 100) {
      setProductFields({ sellPrice: "Harga jual minimal Rp 100." });
      return;
    }

    setProductSaving(true);
    const result = await apiRequest<{
      product: ProductOption;
    }>("/api/products", {
      method: "POST",
      json: {
        name: newProductName.trim(),
        category: newProductCategory,
        sellPrice: newProductPrice,
      },
    });
    setProductSaving(false);

    if (!result.ok) {
      setProductError(result.error);
      setProductFields(result.fields ?? {});
      return;
    }

    const product = result.data.product;
    setProductList((current) =>
      [...current, product].sort(
        (a, b) =>
          a.category.localeCompare(b.category) || a.name.localeCompare(b.name),
      ),
    );
    setItems((current) => [
      ...current,
      {
        productId: product.id,
        name: product.name,
        category: product.category,
        unitPrice: product.sellPrice,
        openingStock: 10,
      },
    ]);
    setProductModalOpen(false);
    setNewProductName("");
    setNewProductPrice(0);
    setNewProductCategory("Gorengan");
    toast.success("Produk baru siap dijual.");
  }

  return (
    <>
      <div className="mx-auto w-full max-w-5xl px-4 pt-4 pb-28 sm:px-6 lg:px-8 lg:pt-7 lg:pb-10">
        <div className="mb-5 flex items-center justify-between">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-[#d8c6b5] hover:text-ink"
          >
            <ArrowLeft className="size-3.5" />
            Beranda
          </Link>
          <Badge tone="outline">Langkah {step} dari 3</Badge>
        </div>

        <div className="mb-6">
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Buka shift hari ini
          </h1>
          <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-muted-foreground">
            Isi tiga hal singkat ini, lalu langsung mulai mencatat transaksi.
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_330px] lg:items-start">
          <div className="min-w-0">
            <div className="mb-4 flex items-center gap-1.5 sm:gap-2">
              {steps.map((item, index) => {
                const active = step === item.id;
                const complete = step > item.id;
                return (
                  <div key={item.id} className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn(
                          "grid size-8 shrink-0 place-items-center rounded-full border text-[11px] font-bold transition",
                          complete && "border-brand bg-brand text-white",
                          active && "border-espresso bg-espresso text-white",
                          !active && !complete && "border-line bg-white text-muted-foreground",
                        )}
                      >
                        {complete ? <Check className="size-3.5" /> : item.id}
                      </span>
                      <div className="hidden min-w-0 sm:block">
                        <p
                          className={cn(
                            "truncate text-[12px] leading-tight font-bold",
                            active || complete ? "text-ink" : "text-muted-foreground",
                          )}
                        >
                          {item.title}
                        </p>
                        <p className="truncate text-[10px] text-muted-foreground/80">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                    {index < steps.length - 1 ? (
                      <span
                        className={cn(
                          "mx-1 h-px min-w-3 flex-1 rounded-full",
                          complete ? "bg-brand" : "bg-line",
                        )}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>

            <div className="card overflow-hidden">
              <div className="border-b border-line/80 px-4 py-4 sm:px-6 sm:py-5">
                <p className="text-[11px] font-bold tracking-[0.12em] text-brand uppercase">
                  {steps[step - 1].subtitle}
                </p>
                <h2 className="mt-1 font-display text-xl font-bold tracking-[-0.02em] text-ink">
                  {step === 1 && "Mau jualan di cabang mana?"}
                  {step === 2 && "Berapa modal uang cash hari ini?"}
                  {step === 3 && "Produk apa saja yang dibawa?"}
                </h2>
                <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
                  {step === 1 &&
                    "Pilih gerobak atau cabangmu. Kalau belum ada, tambahkan langsung di sini."}
                  {step === 2 &&
                    "Uang ini dipakai untuk kembalian. Modal tidak dihitung sebagai omzet."}
                  {step === 3 &&
                    "Pilih produk, atur harga jual dan stok awal. Bisa tambah produk baru juga."}
                </p>
              </div>

              <div className="p-4 sm:p-6">
                {step === 1 ? (
                  <div className="space-y-3">
                    {branchList.length > 0 ? (
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {branchList.map((branch) => {
                          const selected = branch.id === branchId;
                          return (
                            <button
                              key={branch.id}
                              type="button"
                              onClick={() => setBranchId(branch.id)}
                              className={cn(
                                "group flex items-start gap-3 rounded-2xl border p-3.5 text-left transition",
                                selected
                                  ? "border-brand bg-brand-soft ring-2 ring-brand/10"
                                  : "border-line bg-white hover:border-[#d8c5b4] hover:bg-[#fffaf3]",
                              )}
                            >
                              <span
                                className={cn(
                                  "mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl transition",
                                  selected
                                    ? "bg-brand text-white"
                                    : "bg-[#f6eee5] text-[#8e7764]",
                                )}
                              >
                                <Store className="size-4" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-[13px] leading-snug font-bold text-ink">
                                  {branch.name}
                                </span>
                                <span className="mt-0.5 line-clamp-2 block text-[10px] leading-relaxed text-muted-foreground">
                                  {branch.address || "Tanpa alamat"}
                                </span>
                              </span>
                              <span
                                className={cn(
                                  "mt-0.5 grid size-4.5 shrink-0 place-items-center rounded-full border",
                                  selected
                                    ? "border-brand bg-brand text-white"
                                    : "border-[#d9c9b9] bg-white",
                                )}
                              >
                                {selected ? <Check className="size-3" /> : null}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-dashed border-line bg-[#fffaf3] p-5 text-center">
                        <Store className="mx-auto size-6 text-brand" />
                        <p className="mt-2 text-sm font-bold text-ink">
                          Belum ada cabang
                        </p>
                        <p className="mt-1 text-[12px] text-muted-foreground">
                          Tambahkan cabang pertama untuk mulai berjualan.
                        </p>
                      </div>
                    )}

                    {branchFormOpen ? (
                      <form
                        onSubmit={handleAddBranch}
                        className="animate-fade-up rounded-2xl border border-[#ead9c8] bg-[#fffaf3] p-3.5 sm:p-4"
                      >
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <p className="text-[12px] font-bold text-ink">
                            Cabang baru
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setBranchFormOpen(false);
                              setBranchError(null);
                            }}
                            className="text-[11px] font-semibold text-muted-foreground hover:text-ink"
                          >
                            Batal
                          </button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="Nama cabang" htmlFor="new-branch-name" required>
                            <Input
                              id="new-branch-name"
                              value={branchName}
                              onChange={(event) => setBranchName(event.target.value)}
                              placeholder="mis. Gerobak Alun-Alun"
                              autoFocus
                              maxLength={60}
                            />
                          </Field>
                          <Field
                            label="Keterangan lokasi"
                            htmlFor="new-branch-address"
                            optional
                          >
                            <Input
                              id="new-branch-address"
                              value={branchAddress}
                              onChange={(event) => setBranchAddress(event.target.value)}
                              placeholder="Patokan lokasi gerobak"
                              maxLength={160}
                            />
                          </Field>
                        </div>
                        {branchError ? (
                          <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-berry">
                            <CircleAlert className="size-3.5" /> {branchError}
                          </p>
                        ) : null}
                        <Button
                          type="submit"
                          size="sm"
                          className="mt-3"
                          loading={branchSaving}
                        >
                          Simpan cabang
                        </Button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setBranchFormOpen(true)}
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#d7c4b1] bg-transparent px-3 py-3 text-xs font-semibold text-[#8d765f] transition hover:border-brand hover:bg-brand-soft/50 hover:text-brand-dark"
                      >
                        <Plus className="size-4" />
                        Cabang belum ada? Tambah cabang baru
                      </button>
                    )}
                  </div>
                ) : null}

                {step === 2 ? (
                  <div className="mx-auto max-w-md">
                    <div className="relative overflow-hidden rounded-2xl bg-espresso p-5 text-white">
                      <div className="pointer-events-none absolute -top-10 -right-10 size-40 rounded-full bg-brand/30 blur-2xl" />
                      <div className="relative flex items-center gap-2 text-[11px] font-semibold text-white/55">
                        <Wallet className="size-4 text-sun" />
                        Modal kas untuk kembalian
                      </div>
                      <div className="relative mt-4">
                        <label
                          htmlFor="opening-cash"
                          className="mb-2 block text-[11px] font-medium tracking-[0.06em] text-white/45 uppercase"
                        >
                          Uang cash di awal shift
                        </label>
                        <MoneyInput
                          id="opening-cash"
                          value={openingCash}
                          onValueChange={setOpeningCash}
                          size="lg"
                          autoFocus
                          containerClassName="border-white/15 bg-white/[0.08] focus-within:border-sun/60 focus-within:ring-sun/10 hover:border-white/25"
                          inputClassName="text-white placeholder:text-white/25"
                          className="pl-2"
                        />
                      </div>
                      <p className="relative mt-3 text-[10px] leading-relaxed text-white/35">
                        Pastikan uang fisik yang kamu bawa sesuai dengan nominal
                        ini. Uang ini tidak masuk omzet.
                      </p>
                    </div>

                    <div className="mt-4">
                      <p className="mb-2 text-[11px] font-semibold text-muted-foreground">
                        Pilih cepat
                      </p>
                      <div className="grid grid-cols-3 gap-2">
                        {[100_000, 150_000, 200_000, 250_000, 300_000, 500_000].map(
                          (amount) => (
                            <button
                              key={amount}
                              type="button"
                              onClick={() => setOpeningCash(amount)}
                              className={cn(
                                "rounded-xl border px-2 py-2.5 text-[12px] font-semibold transition",
                                openingCash === amount
                                  ? "border-brand bg-brand-soft text-brand-dark"
                                  : "border-line bg-white text-[#776454] hover:border-[#d8c5b4]",
                              )}
                            >
                              {formatRupiah(amount)}
                            </button>
                          ),
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-sun-soft px-3.5 py-3">
                      <Banknote className="mt-0.5 size-4 shrink-0 text-[#a77505]" />
                      <p className="text-[11px] leading-relaxed text-[#81631b]">
                        Nanti saat tutup shift, sistem akan menghitung{" "}
                        <strong>kas seharusnya</strong> dari modal ini ditambah
                        penjualan tunai dikurangi pengeluaran shift.
                      </p>
                    </div>
                  </div>
                ) : null}

                {step === 3 ? (
                  <div className="space-y-5">
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[#ad9a8a]" />
                        <Input
                          value={search}
                          onChange={(event) => setSearch(event.target.value)}
                          placeholder="Cari produk..."
                          className="pl-10"
                          aria-label="Cari produk"
                        />
                      </div>
                      <Button
                        variant="secondary"
                        onClick={() => setProductModalOpen(true)}
                        className="shrink-0"
                      >
                        <Plus className="size-4" />
                        Produk baru
                      </Button>
                    </div>

                    {items.length > 0 ? (
                      <div>
                        <div className="mb-2.5 flex items-center justify-between">
                          <p className="text-[11px] font-bold tracking-[0.08em] text-muted-foreground uppercase">
                            Dijual hari ini
                          </p>
                          <Badge tone="brand">{items.length} produk</Badge>
                        </div>
                        <div className="space-y-2.5">
                          {items.map((item) => {
                            const meta = categoryMeta(item.category);
                            return (
                              <div
                                key={item.productId}
                                className="rounded-2xl border border-line bg-[#fffcf8] p-3"
                              >
                                <div className="flex items-center gap-2.5">
                                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white text-base shadow-sm">
                                    {meta.emoji}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-[13px] font-bold text-ink">
                                      {item.name}
                                    </p>
                                    <p className="text-[10px] text-muted-foreground">
                                      {item.category}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => toggleProduct({
                                      id: item.productId,
                                      name: item.name,
                                      category: item.category,
                                      sellPrice: item.unitPrice,
                                    })}
                                    className="grid size-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-berry-soft hover:text-berry"
                                    aria-label={`Hapus ${item.name}`}
                                  >
                                    <Trash2 className="size-3.5" />
                                  </button>
                                </div>

                                <div className="mt-3 grid grid-cols-2 gap-2.5">
                                  <div>
                                    <label
                                      htmlFor={`price-${item.productId}`}
                                      className="mb-1 block text-[10px] font-semibold text-muted-foreground"
                                    >
                                      Harga jual
                                    </label>
                                    <MoneyInput
                                      id={`price-${item.productId}`}
                                      value={item.unitPrice}
                                      onValueChange={(value) =>
                                        updateItem(item.productId, { unitPrice: value })
                                      }
                                      containerClassName="rounded-lg"
                                      inputClassName="h-9 text-[13px]"
                                      className="pr-2.5"
                                    />
                                  </div>
                                  <div>
                                    <label className="mb-1 block text-[10px] font-semibold text-muted-foreground">
                                      Stok awal
                                    </label>
                                    <div className="flex h-10 items-center justify-between rounded-lg border border-line bg-white px-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateItem(item.productId, {
                                            openingStock: Math.max(
                                              1,
                                              item.openingStock - 1,
                                            ),
                                          })
                                        }
                                        className="grid size-8 place-items-center rounded-md text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink"
                                        aria-label="Kurangi stok"
                                      >
                                        <Minus className="size-3.5" />
                                      </button>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        value={item.openingStock}
                                        onChange={(event) => {
                                          const digits = event.target.value
                                            .replace(/\D/g, "")
                                            .slice(0, 5);
                                          updateItem(item.productId, {
                                            openingStock: digits
                                              ? Math.max(1, Number(digits))
                                              : 1,
                                          });
                                        }}
                                        className="w-9 bg-transparent text-center text-[13px] font-bold text-ink outline-none"
                                        aria-label={`Stok ${item.name}`}
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateItem(item.productId, {
                                            openingStock: item.openingStock + 1,
                                          })
                                        }
                                        className="grid size-8 place-items-center rounded-md text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink"
                                        aria-label="Tambah stok"
                                      >
                                        <Plus className="size-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-dashed border-[#dcc9b7] bg-[#fffaf3] p-5 text-center">
                        <span className="mx-auto grid size-10 place-items-center rounded-xl bg-white text-brand shadow-sm">
                          <Cookie className="size-5" />
                        </span>
                        <p className="mt-2.5 text-[13px] font-bold text-ink">
                          Belum ada produk dipilih
                        </p>
                        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                          Ketuk produk di bawah untuk menambahkannya ke shift.
                        </p>
                      </div>
                    )}

                    <div>
                      <div className="mb-2.5 flex items-center justify-between">
                        <p className="text-[11px] font-bold tracking-[0.08em] text-muted-foreground uppercase">
                          Pilih dari produk
                        </p>
                        <span className="text-[10px] text-muted-foreground">
                          {filteredProducts.length} tersedia
                        </span>
                      </div>
                      <div className="max-h-none space-y-2 overflow-visible pr-1 lg:max-h-[360px] lg:overflow-y-auto">
                        {filteredProducts.map((product) => {
                          const selected = selectedIds.has(product.id);
                          const meta = categoryMeta(product.category);
                          return (
                            <button
                              key={product.id}
                              type="button"
                              onClick={() => toggleProduct(product)}
                              className={cn(
                                "flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition",
                                selected
                                  ? "border-brand/30 bg-brand-soft/60"
                                  : "border-line bg-white hover:border-[#d8c5b4] hover:bg-[#fffaf3]",
                              )}
                            >
                              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white text-base shadow-sm">
                                {meta.emoji}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[12px] font-semibold text-ink">
                                  {product.name}
                                </span>
                                <span className="mt-0.5 block text-[10px] text-muted-foreground">
                                  {product.category} · {formatRupiah(product.sellPrice)}
                                </span>
                              </span>
                              <span
                                className={cn(
                                  "grid size-7 shrink-0 place-items-center rounded-full transition",
                                  selected
                                    ? "bg-brand text-white"
                                    : "bg-[#f6eee5] text-[#8f7864]",
                                )}
                              >
                                {selected ? (
                                  <Check className="size-3.5" />
                                ) : (
                                  <Plus className="size-3.5" />
                                )}
                              </span>
                            </button>
                          );
                        })}
                        {filteredProducts.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-line bg-[#fffaf3] px-4 py-6 text-center">
                            <p className="text-[12px] font-semibold text-ink">
                              Produk tidak ditemukan
                            </p>
                            <button
                              type="button"
                              onClick={() => setProductModalOpen(true)}
                              className="mt-1.5 text-[11px] font-bold text-brand hover:text-brand-dark"
                            >
                              Buat produk baru
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center justify-between rounded-xl bg-[#f8f1e8] px-3.5 py-3 text-[11px]">
                      <span className="text-muted-foreground">
                        {items.length} produk · {totalStock} pcs
                      </span>
                      <span className="font-bold text-ink">
                        Nilai jual {formatRupiah(stockValue)}
                      </span>
                    </div>
                  </div>
                ) : null}

                {submitError ? (
                  <div className="mt-4 flex items-start gap-2 rounded-xl border border-berry/15 bg-berry-soft px-3.5 py-3 text-[12px] leading-relaxed text-berry">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" />
                    <span>{submitError}</span>
                  </div>
                ) : null}
              </div>

              <div className="hidden items-center justify-between gap-3 border-t border-line/80 bg-[#fffaf3] px-6 py-4 lg:flex">
                {step > 1 ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSubmitError(null);
                      setStep((current) => current - 1);
                    }}
                    disabled={submitting}
                  >
                    <ChevronLeft className="size-4" />
                    Kembali
                  </Button>
                ) : (
                  <Link
                    href="/dashboard"
                    className="text-xs font-semibold text-muted-foreground hover:text-ink"
                  >
                    Nanti saja
                  </Link>
                )}
                <Button
                  onClick={goNext}
                  loading={submitting}
                  disabled={
                    (step === 1 && !branchId) ||
                    (step === 3 && items.length === 0)
                  }
                >
                  {step === 3 ? "Buka shift & mulai" : "Lanjut"}
                  {step === 3 ? (
                    <Sparkles className="size-4" />
                  ) : (
                    <ArrowRight className="size-4" />
                  )}
                </Button>
              </div>
            </div>
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-24 space-y-4">
              <div className="card p-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-ink">
                    Ringkasan shift
                  </h2>
                  <CheckCircle2
                    className={cn(
                      "size-5",
                      branchId && items.length > 0
                        ? "text-leaf"
                        : "text-[#ddcebe]",
                    )}
                  />
                </div>
                <div className="mt-4 space-y-3">
                  <SummaryRow
                    label="Cabang"
                    value={selectedBranch?.name ?? "Belum dipilih"}
                    muted={!selectedBranch}
                  />
                  <SummaryRow
                    label="Modal kas"
                    value={formatRupiah(openingCash)}
                  />
                  <SummaryRow
                    label="Jenis produk"
                    value={`${items.length} produk`}
                    muted={items.length === 0}
                  />
                  <SummaryRow
                    label="Total stok"
                    value={`${formatNumber(totalStock)} pcs`}
                    muted={items.length === 0}
                  />
                  <div className="border-t border-dashed border-line pt-3">
                    <SummaryRow
                      label="Nilai stok jual"
                      value={formatRupiah(stockValue)}
                      bold
                    />
                  </div>
                </div>
              </div>

              <div className="relative overflow-hidden rounded-3xl bg-espresso p-5 text-white">
                <div className="dotted-light pointer-events-none absolute inset-0 opacity-20" />
                <div className="relative">
                  <span className="grid size-8 place-items-center rounded-xl bg-white/10 text-sun">
                    <Sparkles className="size-4" />
                  </span>
                  <p className="mt-3 font-display text-base leading-snug font-bold">
                    Tidak menemukan cabang atau produk?
                  </p>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-white/50">
                    Kamu bisa menambahkannya langsung di langkah ini. Admin juga
                    bisa merapikan datanya nanti.
                  </p>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Mobile action bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas/95 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden">
        <div className="mx-auto max-w-lg">
          {step > 1 ? (
            <div className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-[#fff8ef] px-2.5 py-1.5 text-[9px]">
              <span className="truncate font-semibold text-ink">
                {selectedBranch?.name ?? "Pilih cabang"}
              </span>
              <span className="shrink-0 text-muted-foreground">
                {step === 2
                  ? `Modal ${formatRupiah(openingCash)}`
                  : `${items.length} produk · ${formatRupiah(stockValue)}`}
              </span>
            </div>
          ) : null}
          <div className="flex items-center gap-2.5">
            {step > 1 ? (
              <Button
                variant="secondary"
                size="icon"
                className="size-12 shrink-0"
                onClick={() => {
                  setSubmitError(null);
                  setStep((current) => current - 1);
                }}
                disabled={submitting}
                aria-label="Kembali"
              >
                <ChevronLeft className="size-5" />
              </Button>
            ) : null}
            <div className="min-w-0 flex-1">
              <Button
                className="h-12 w-full"
                onClick={goNext}
                loading={submitting}
                disabled={
                  (step === 1 && !branchId) ||
                  (step === 3 && items.length === 0)
                }
              >
                {step === 3 ? "Buka shift & mulai" : "Lanjut"}
                {step === 3 ? (
                  <Sparkles className="size-4" />
                ) : (
                  <ArrowRight className="size-4" />
                )}
              </Button>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={productModalOpen}
        onClose={() => {
          if (!productSaving) {
            setProductModalOpen(false);
            setProductError(null);
            setProductFields({});
          }
        }}
        title="Produk baru"
        description="Tambahkan snack atau minuman yang belum ada di daftar."
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setProductModalOpen(false)}
              disabled={productSaving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="new-product-form"
              className="flex-1"
              loading={productSaving}
            >
              Simpan produk
            </Button>
          </div>
        }
      >
        <form id="new-product-form" onSubmit={handleAddProduct} className="space-y-4">
          <Field
            label="Nama produk"
            htmlFor="new-product-name"
            required
            error={productFields.name}
          >
            <Input
              id="new-product-name"
              value={newProductName}
              onChange={(event) => setNewProductName(event.target.value)}
              placeholder="mis. Cireng Bumbu Rujak"
              autoFocus
              maxLength={80}
            />
          </Field>
          <Field
            label="Kategori"
            htmlFor="new-product-category"
            required
            error={productFields.category}
          >
            <Select
              id="new-product-category"
              value={newProductCategory}
              onChange={(event) => setNewProductCategory(event.target.value)}
            >
              {PRODUCT_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Harga jual"
            htmlFor="new-product-price"
            required
            hint="Harga ini bisa kamu ubah lagi di daftar stok shift."
            error={productFields.sellPrice}
          >
            <MoneyInput
              id="new-product-price"
              value={newProductPrice}
              onValueChange={setNewProductPrice}
              placeholder="10.000"
            />
          </Field>
          {productError ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-[12px] text-berry">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              {productError}
            </div>
          ) : null}
        </form>
      </Modal>
    </>
  );
}

function SummaryRow({
  label,
  value,
  muted,
  bold,
}: {
  label: string;
  value: string;
  muted?: boolean;
  bold?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span
        className={cn(
          "max-w-[190px] truncate text-right text-[12px] font-semibold",
          muted ? "text-[#b1a090]" : "text-ink",
          bold && "font-display text-[15px] font-bold",
        )}
      >
        {value}
      </span>
    </div>
  );
}
