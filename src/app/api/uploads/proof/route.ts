import { NextResponse } from "next/server";
import { apiError, withRouteErrors } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import {
  MAX_PROOF_IMAGE_BYTES,
  uploadProofImage,
} from "@/lib/storage";

export const runtime = "nodejs";

function isUploadedFile(value: FormDataEntryValue | null): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as File).arrayBuffer === "function" &&
    typeof (value as File).type === "string" &&
    typeof (value as File).size === "number"
  );
}

/**
 * Unggah satu foto bukti (QRIS/pengeluaran). Wajib login; validasi MIME,
 * magic bytes, ukuran, dan folder dilakukan lagi di `uploadProofImage`.
 */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return apiError("Kirim berkas sebagai multipart/form-data.", 400);
  }

  const file = formData.get("file");
  if (!isUploadedFile(file)) {
    return apiError("Berkas foto wajib diunggah.", 400);
  }
  if (file.size <= 0) {
    return apiError("Berkas foto kosong.", 400);
  }
  if (file.size > MAX_PROOF_IMAGE_BYTES) {
    return apiError("Ukuran foto bukti maksimal 2 MB.", 400);
  }

  const folderValue = formData.get("folder");
  if (folderValue !== null && typeof folderValue !== "string") {
    return apiError("Folder foto bukti tidak valid.", 400);
  }

  // Foto nota belanja hanya boleh diunggah pemegang akses kelola inventori.
  // Folder QRIS/pengeluaran tetap memakai aturan lama (cukup login).
  if (
    folderValue === "purchases" &&
    !hasPermission(auth.user.role, "inventory:manage", auth.user.permissions)
  ) {
    return apiError("Anda tidak memiliki izin mengunggah foto nota belanja.", 403);
  }

  // Foto diri karyawan dan foto absen hanya masuk lewat form masing-masing.
  if (folderValue === "employees" || folderValue === "attendance") {
    return apiError("Folder foto bukti tidak valid.", 400);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const uploaded = await uploadProofImage({
    buffer,
    mimeType: file.type,
    folder: folderValue || undefined,
    filename: file.name,
  });

  return NextResponse.json(
    {
      key: uploaded.key,
      url: `/api/files/${uploaded.key}`,
      mimeType: uploaded.mimeType,
      size: uploaded.size,
    },
    { status: 201 },
  );
});
