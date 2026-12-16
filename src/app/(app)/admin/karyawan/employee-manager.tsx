"use client";

import { useState } from "react";
import { Copy, IdCard, Search } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { EMPLOYEE_FORM_PATH } from "@/lib/employees";
import { formatPhone } from "@/lib/normalize";
import type { EmployeeRow, LinkableAccount } from "@/queries/employees";
import { EmployeeDetail, EmployeePhoto } from "./employee-detail";

export function EmployeeManager({
  employees,
  accounts,
}: {
  employees: EmployeeRow[];
  accounts: LinkableAccount[];
}) {
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const linkedIds = new Set(employees.map((employee) => employee.userId));
  const freeAccounts = accounts.filter((account) => !linkedIds.has(account.id));
  const missing = freeAccounts.filter((account) =>
    account.role.startsWith("STAFF_"),
  );
  const keyword = search.trim().toLowerCase();
  const shown = employees.filter(
    (employee) =>
      employee.fullName.toLowerCase().includes(keyword) ||
      employee.account?.name.toLowerCase().includes(keyword),
  );
  const opened = employees.find((employee) => employee.id === openId);

  async function copyLink() {
    const link = `${window.location.origin}${EMPLOYEE_FORM_PATH}`;
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Tautan form disalin. Tinggal tempel di WhatsApp.");
    } catch {
      toast.error(`Tidak bisa menyalin. Tautannya: ${link}`);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Khusus owner"
        title="Data karyawan"
        description="Bagikan tautan form ke semua karyawan. Data yang mereka isi masuk ke sini dan hanya bisa dilihat owner."
        actions={
          <Button onClick={copyLink}>
            <Copy className="size-4" />
            Salin tautan form
          </Button>
        }
      />

      {missing.length > 0 ? (
        <details className="card px-4 py-3 text-sm">
          <summary className="cursor-pointer font-semibold text-ink">
            {missing.length} akun staff belum tertaut ke data karyawan
          </summary>
          <p className="mt-2 leading-relaxed text-muted-foreground">
            {missing.map((account) => account.name).join(", ")}
          </p>
        </details>
      ) : null}

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line/80 p-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-display text-base font-bold text-ink">
            {employees.length} karyawan sudah mengisi
          </h2>
          <div className="relative sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari nama"
              aria-label="Cari nama karyawan"
              className="pl-9"
            />
          </div>
        </div>
        {shown.length > 0 ? (
          <ul className="divide-y divide-line/70">
            {shown.map((employee) => (
              <li key={employee.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(employee.id)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-[#fffaf3]"
                >
                  <EmployeePhoto employee={employee} className="size-12" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">
                      {employee.fullName}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {formatPhone(employee.phone)}
                    </span>
                  </span>
                  <AccountBadge employee={employee} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="p-4">
            <EmptyState
              icon={<IdCard className="size-5" />}
              title={
                employees.length === 0
                  ? "Belum ada yang mengisi"
                  : "Nama tidak ditemukan"
              }
              description={
                employees.length === 0
                  ? "Salin tautan form, lalu kirim ke grup WhatsApp karyawan."
                  : undefined
              }
            />
          </div>
        )}
      </section>

      {opened ? (
        <EmployeeDetail
          key={opened.id}
          employee={opened}
          freeAccounts={freeAccounts}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </div>
  );
}

function AccountBadge({ employee }: { employee: EmployeeRow }) {
  if (employee.account) return <Badge tone="success">Tertaut</Badge>;
  return employee.hasAccount ? (
    <Badge tone="warning">Perlu dicek</Badge>
  ) : (
    <Badge>Tanpa akun</Badge>
  );
}
