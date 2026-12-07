"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

type BulkSelectionContextValue = {
  selectedIds: string[];
  selectedSet: Set<string>;
  selectedCount: number;
  selectableCount: number;
  allSelected: boolean;
  someSelected: boolean;
  toggle: (id: string) => void;
  toggleAll: () => void;
  clear: () => void;
};

const BulkSelectionContext = createContext<BulkSelectionContextValue | null>(
  null,
);

/**
 * State pilihan massal untuk tabel persetujuan. `selectableIds` boleh berubah
 * setiap render (mis. setelah `router.refresh()`): pilihan yang tidak lagi
 * ada di daftar otomatis tersaring lewat `useMemo`, tanpa `setState` di effect.
 */
export function BulkSelectionProvider({
  selectableIds,
  children,
}: {
  selectableIds: readonly string[];
  children: ReactNode;
}) {
  const [rawSelected, setRawSelected] = useState<string[]>([]);

  const selectableSet = useMemo(() => new Set(selectableIds), [selectableIds]);
  const selectedIds = useMemo(
    () => rawSelected.filter((id) => selectableSet.has(id)),
    [rawSelected, selectableSet],
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const selectedCount = selectedIds.length;
  const selectableCount = selectableIds.length;
  const allSelected = selectableCount > 0 && selectedCount === selectableCount;
  const someSelected = selectedCount > 0;

  const toggle = useCallback(
    (id: string) => {
      setRawSelected((current) => {
        if (current.includes(id)) {
          return current.filter((item) => item !== id);
        }
        if (!selectableSet.has(id)) return current;
        return [...current, id];
      });
    },
    [selectableSet],
  );

  const toggleAll = useCallback(() => {
    setRawSelected(allSelected ? [] : [...selectableIds]);
  }, [allSelected, selectableIds]);

  const clear = useCallback(() => setRawSelected([]), []);

  const value = useMemo<BulkSelectionContextValue>(
    () => ({
      selectedIds,
      selectedSet,
      selectedCount,
      selectableCount,
      allSelected,
      someSelected,
      toggle,
      toggleAll,
      clear,
    }),
    [
      selectedIds,
      selectedSet,
      selectedCount,
      selectableCount,
      allSelected,
      someSelected,
      toggle,
      toggleAll,
      clear,
    ],
  );

  return (
    <BulkSelectionContext.Provider value={value}>
      {children}
    </BulkSelectionContext.Provider>
  );
}

export function useBulkSelection() {
  const context = useContext(BulkSelectionContext);
  if (!context) {
    throw new Error(
      "useBulkSelection harus dipakai di dalam BulkSelectionProvider.",
    );
  }
  return context;
}

const checkboxClass =
  "size-4 cursor-pointer rounded border-line accent-brand disabled:cursor-not-allowed disabled:opacity-40";

/**
 * Checkbox "pilih semua" dengan status indeterminate saat sebagian baris
 * dipilih. Indeterminate hanya bisa diatur lewat DOM, jadi disinkronkan di
 * effect (bukan saat render).
 */
export function BulkSelectAllCheckbox({
  label = "Pilih semua di halaman ini",
}: {
  label?: string;
}) {
  const { allSelected, someSelected, selectableCount, toggleAll } =
    useBulkSelection();
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = someSelected && !allSelected;
  }, [someSelected, allSelected]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={allSelected}
      disabled={selectableCount === 0}
      onChange={toggleAll}
      aria-label={label}
      title={label}
      className={checkboxClass}
    />
  );
}

/** Checkbox per baris untuk memilih satu item pada aksi massal. */
export function BulkSelectRowCheckbox({
  id,
  label,
  disabled = false,
  disabledTitle,
}: {
  id: string;
  label: string;
  disabled?: boolean;
  disabledTitle?: string;
}) {
  const { selectedSet, toggle } = useBulkSelection();

  return (
    <span className="inline-flex min-h-8 min-w-8 items-center justify-center">
      <input
        type="checkbox"
        checked={!disabled && selectedSet.has(id)}
        disabled={disabled}
        title={disabled ? disabledTitle : undefined}
        aria-label={label}
        onChange={() => toggle(id)}
        className={checkboxClass}
      />
    </span>
  );
}
