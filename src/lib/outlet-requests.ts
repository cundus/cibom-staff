/** Label status permintaan gerobak; dipakai halaman admin dan beranda staff. */
export const OUTLET_REQUEST_STATUS = {
  NOT_NEEDED: { label: "Tidak butuh barang", tone: "neutral" },
  PENDING: { label: "Menunggu gudang", tone: "warning" },
  SENT: { label: "Sudah dikirim", tone: "brand" },
  DISCREPANCY: { label: "Ada selisih", tone: "danger" },
  RECEIVED: { label: "Sudah diterima", tone: "success" },
  REJECTED: { label: "Ditolak", tone: "danger" },
  CANCELLED: { label: "Diganti", tone: "neutral" },
  VOID: { label: "Kiriman dibatalkan", tone: "neutral" },
} as const;
