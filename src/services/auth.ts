import { normalizeEmail, normalizePhone } from "@/lib/normalize";
import { verifyPassword } from "@/lib/password";
import { findUserByIdentifiers } from "@/queries/users";
import { ServiceError } from "./errors";

/**
 * Verifikasi login dengan email, nomor HP, atau username. Mengembalikan user
 * bila valid; melempar `ServiceError` bila akun tidak ada, nonaktif, atau
 * password salah.
 */
export async function authenticate(identifier: string, password: string) {
  const trimmed = identifier.trim();
  const user = await findUserByIdentifiers({
    username: trimmed.toLowerCase(),
    email: trimmed.includes("@") ? normalizeEmail(trimmed) : null,
    phone: normalizePhone(trimmed),
  });

  if (!user) {
    throw new ServiceError("Akun tidak ditemukan. Periksa kembali data login.", 401);
  }
  if (!user.isActive) {
    throw new ServiceError("Akun ini sedang dinonaktifkan. Hubungi admin CIBOM.", 403);
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    throw new ServiceError("Password yang kamu masukkan belum tepat.", 401);
  }

  return user;
}

export function homePathFor(role: "ADMIN" | "STAFF") {
  return role === "ADMIN" ? "/admin" : "/dashboard";
}
