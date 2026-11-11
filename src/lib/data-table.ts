/**
 * State tabel berbasis URL untuk `DataTable` (server component).
 *
 * Halaman, ukuran halaman, urutan, dan kata kunci pencarian disimpan di query
 * string, sehingga tabel bekerja tanpa JS, bisa di-bookmark, dan filter lain
 * di URL (mis. `from`, `to`, `branchId`) ikut terbawa.
 *
 * Pakai `prefix` bila satu halaman punya lebih dari satu tabel, mis.
 * `prefix: "trx_"` menghasilkan `trx_page`, `trx_sort`, dan seterusnya.
 */

export type SortDir = "asc" | "desc";

export type RawSearchParams = Record<string, string | string[] | undefined>;

export type TableParamKeys = {
  page: string;
  size: string;
  sort: string;
  dir: string;
  q: string;
};

export type TableConfig<S extends string> = {
  /** Kolom yang boleh dipakai untuk mengurutkan. Nilai lain di URL diabaikan. */
  sortKeys: readonly S[];
  defaultSort?: { key: S; dir: SortDir };
  pageSizes?: readonly number[];
  defaultPageSize?: number;
  prefix?: string;
};

export type TableState<S extends string = string> = {
  page: number;
  pageSize: number;
  /** Siap dipakai di `.offset(state.offset)`. */
  offset: number;
  sort: S | null;
  dir: SortDir;
  /** Kata kunci pencarian yang sudah di-trim; string kosong berarti tanpa pencarian. */
  q: string;
  keys: TableParamKeys;
  pageSizes: readonly number[];
  defaultPageSize: number;
  defaultSort: { key: S; dir: SortDir } | null;
};

const DEFAULT_PAGE_SIZES = [10, 25, 50, 100] as const;
const MAX_QUERY_LENGTH = 100;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function positiveInt(value: string | undefined): number | null {
  if (!value || !/^\d{1,6}$/.test(value)) return null;
  const parsed = Number(value);
  return parsed > 0 ? parsed : null;
}

export function tableParamKeys(prefix = ""): TableParamKeys {
  return {
    page: `${prefix}page`,
    size: `${prefix}size`,
    sort: `${prefix}sort`,
    dir: `${prefix}dir`,
    q: `${prefix}q`,
  };
}

export function parseTableParams<S extends string>(
  params: RawSearchParams,
  config: TableConfig<S>,
): TableState<S> {
  const keys = tableParamKeys(config.prefix);
  const pageSizes = config.pageSizes ?? DEFAULT_PAGE_SIZES;
  const defaultPageSize = config.defaultPageSize ?? pageSizes[0] ?? 25;

  const requestedSize = positiveInt(first(params[keys.size]));
  const pageSize =
    requestedSize && pageSizes.includes(requestedSize)
      ? requestedSize
      : defaultPageSize;
  const page = positiveInt(first(params[keys.page])) ?? 1;

  const rawSort = first(params[keys.sort]);
  const validSort = config.sortKeys.find((key) => key === rawSort) ?? null;
  const rawDir = first(params[keys.dir]);

  let sort: S | null;
  let dir: SortDir;
  if (validSort) {
    sort = validSort;
    dir = rawDir === "desc" ? "desc" : "asc";
  } else {
    sort = config.defaultSort?.key ?? null;
    dir = config.defaultSort?.dir ?? "asc";
  }

  const q = (first(params[keys.q]) ?? "").trim().slice(0, MAX_QUERY_LENGTH);

  return {
    page,
    pageSize,
    offset: (page - 1) * pageSize,
    sort,
    dir,
    q,
    keys,
    pageSizes,
    defaultPageSize,
    defaultSort: config.defaultSort ?? null,
  };
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/**
 * Nomor halaman yang ditampilkan di pagination, dengan `"…"` sebagai celah.
 * Contoh: halaman 6 dari 20 → `[1, "…", 5, 6, 7, "…", 20]`.
 */
export function pageWindow(
  current: number,
  count: number,
  siblings = 1,
): (number | "…")[] {
  const pages = new Set<number>([1, count]);
  for (let page = current - siblings; page <= current + siblings; page++) {
    if (page >= 1 && page <= count) pages.add(page);
  }
  const sorted = [...pages].sort((a, b) => a - b);
  const result: (number | "…")[] = [];
  for (const page of sorted) {
    const previous = result.at(-1);
    if (typeof previous === "number" && page - previous === 2) {
      result.push(previous + 1);
    } else if (typeof previous === "number" && page - previous > 2) {
      result.push("…");
    }
    result.push(page);
  }
  return result;
}

/**
 * Bangun URL baru dari query string sekarang. Nilai `null`/`undefined` di
 * `patch` menghapus parameter tersebut; parameter lain tetap dipertahankan.
 */
export function tableHref(
  pathname: string,
  params: RawSearchParams,
  patch: Record<string, string | number | null | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key in patch || value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      search.append(key, item);
    }
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value !== null && value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/**
 * Sort, cari, dan potong per halaman di memori — untuk data kecil yang sudah
 * diagregasi (mis. per hari atau per cabang) sehingga tidak perlu query ulang.
 */
export function paginateInMemory<T, S extends string>(
  rows: readonly T[],
  state: TableState<S>,
  options: {
    sortValues: Record<S, (row: T) => string | number | null>;
    searchText?: (row: T) => string;
  },
) {
  const q = state.q.toLowerCase();
  const filtered =
    q && options.searchText
      ? rows.filter((row) => options.searchText!(row).toLowerCase().includes(q))
      : [...rows];

  if (state.sort) {
    const value = options.sortValues[state.sort];
    const factor = state.dir === "asc" ? 1 : -1;
    filtered.sort((a, b) => {
      const left = value(a);
      const right = value(b);
      if (left === right) return 0;
      if (left === null) return 1;
      if (right === null) return -1;
      if (typeof left === "string" && typeof right === "string") {
        return left.localeCompare(right, "id") * factor;
      }
      return (left < right ? -1 : 1) * factor;
    });
  }

  return {
    rows: filtered.slice(state.offset, state.offset + state.pageSize),
    total: filtered.length,
    all: filtered,
  };
}
