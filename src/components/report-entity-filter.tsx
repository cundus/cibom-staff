"use client";

import { useState } from "react";

export type ReportBranchOption = {
  id: string;
  name: string;
  businessUnitId: string;
};

export type ReportBusinessUnitOption = {
  id: string;
  name: string;
};

/**
 * Pasangan dropdown Unit Usaha + Cabang untuk form filter laporan. Daftar
 * cabang mengikuti unit yang dipilih, dan cabang yang bukan milik unit baru
 * otomatis direset agar query tidak menghasilkan data kosong.
 */
export function ReportEntityFilterFields({
  businessUnits,
  branches,
  initialBusinessUnitId,
  initialBranchId,
}: {
  businessUnits: ReportBusinessUnitOption[];
  branches: ReportBranchOption[];
  initialBusinessUnitId?: string;
  initialBranchId?: string;
}) {
  const [businessUnitId, setBusinessUnitId] = useState(
    initialBusinessUnitId ?? "",
  );
  const [branchId, setBranchId] = useState(initialBranchId ?? "");
  const [prevInitial, setPrevInitial] = useState({
    businessUnitId: initialBusinessUnitId ?? "",
    branchId: initialBranchId ?? "",
  });

  const nextUnit = initialBusinessUnitId ?? "";
  const nextBranch = initialBranchId ?? "";
  if (
    prevInitial.businessUnitId !== nextUnit ||
    prevInitial.branchId !== nextBranch
  ) {
    setPrevInitial({ businessUnitId: nextUnit, branchId: nextBranch });
    setBusinessUnitId(nextUnit);
    setBranchId(nextBranch);
  }

  const branchOptions = businessUnitId
    ? branches.filter((branch) => branch.businessUnitId === businessUnitId)
    : branches;

  function changeUnit(next: string) {
    setBusinessUnitId(next);
    if (!next) return;
    const selected = branches.find((branch) => branch.id === branchId);
    if (selected && selected.businessUnitId !== next) setBranchId("");
  }

  return (
    <>
      <div>
        <label
          htmlFor="businessUnitId"
          className="mb-1 block text-xs font-semibold text-muted-foreground"
        >
          Unit usaha
        </label>
        <select
          id="businessUnitId"
          name="businessUnitId"
          value={businessUnitId}
          onChange={(event) => changeUnit(event.target.value)}
          className="input-base rounded-lg pr-8"
        >
          <option value="">Semua unit</option>
          {businessUnits.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label
          htmlFor="branchId"
          className="mb-1 block text-xs font-semibold text-muted-foreground"
        >
          Cabang
        </label>
        <select
          id="branchId"
          name="branchId"
          value={branchId}
          onChange={(event) => setBranchId(event.target.value)}
          className="input-base rounded-lg pr-8"
        >
          <option value="">Semua cabang</option>
          {branchOptions.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
