/** Batas jumlah item yang boleh diproses dalam satu aksi massal. */
export const MAX_BULK_APPROVAL_ITEMS = 100;

export type BulkItemFailure = { id: string; error: string };

export type BulkApprovalResult = {
  succeeded: string[];
  failed: BulkItemFailure[];
};

/**
 * Jalankan `worker` untuk setiap item secara berurutan. Kegagalan satu item
 * tidak menghentikan item berikutnya; hasilnya dipisah antara yang berhasil
 * dan yang gagal beserta pesan errornya.
 */
export async function runBulkOperation<T>(
  items: readonly T[],
  getId: (item: T) => string,
  worker: (item: T) => Promise<void>,
): Promise<BulkApprovalResult> {
  const succeeded: string[] = [];
  const failed: BulkItemFailure[] = [];

  for (const item of items) {
    try {
      await worker(item);
      succeeded.push(getId(item));
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "Gagal memproses item";
      failed.push({ id: getId(item), error: message });
    }
  }

  return { succeeded, failed };
}

/** Ringkas hasil aksi massal menjadi satu kalimat untuk toast/notifikasi. */
export function formatBulkToastMessage(
  noun: string,
  verb: string,
  result: BulkApprovalResult,
): string {
  if (result.failed.length === 0) {
    return `${result.succeeded.length} ${noun} berhasil ${verb}.`;
  }
  if (result.succeeded.length === 0) {
    const reason = result.failed[0]?.error ?? "Terjadi kesalahan.";
    return `Gagal memproses ${result.failed.length} ${noun}: ${reason}`;
  }
  return `${result.succeeded.length} ${noun} berhasil ${verb}, ${result.failed.length} gagal.`;
}
