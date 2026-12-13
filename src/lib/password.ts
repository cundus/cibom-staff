import bcrypt from "bcryptjs";

/** Password awal akun staff baru / setelah direset Admin. */
export const DEFAULT_INITIAL_PASSWORD = "123456";

export function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

export function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}
