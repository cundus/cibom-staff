import { normalizeEmail, normalizePhone } from "@/lib/normalize";
import { hashPassword, verifyPassword } from "@/lib/password";
import { homePathForRole, type Role } from "@/lib/permissions";
import { findUserByIdentifiers } from "@/queries/users";
import { ServiceError } from "./errors";

const INVALID_LOGIN = "Data login atau password salah.";

/**
 * Hash untuk string acak, dibuat sekali per proses. Dipakai saat akun tidak
 * ditemukan supaya waktu respons sama dengan akun yang ada.
 */
let dummyHash: Promise<string> | undefined;
function getDummyHash() {
  dummyHash ??= hashPassword(crypto.randomUUID());
  return dummyHash;
}

/**
 * Verifikasi login dengan email, nomor HP, atau username. Mengembalikan user
 * bila valid. Akun yang tidak ada dan password salah memakai pesan yang sama
 * agar keberadaan akun tidak bocor; status nonaktif baru disebut setelah
 * password terbukti benar.
 */
export async function authenticate(identifier: string, password: string) {
  const trimmed = identifier.trim();
  const user = await findUserByIdentifiers({
    username: trimmed.toLowerCase(),
    email: trimmed.includes("@") ? normalizeEmail(trimmed) : null,
    phone: normalizePhone(trimmed),
  });

  const passwordOk = await verifyPassword(
    password,
    user?.passwordHash ?? (await getDummyHash()),
  );
  if (!user || !passwordOk) {
    throw new ServiceError(INVALID_LOGIN, 401);
  }
  if (!user.isActive) {
    throw new ServiceError("Akun ini sedang dinonaktifkan. Hubungi admin CIBOM.", 403);
  }

  return user;
}

/** Alias lama; halaman awal role kini terpusat di `homePathForRole`. */
export function homePathFor(role: Role) {
  return homePathForRole(role);
}
