import type { User } from "@/db/schema";

/**
 * Data user sesi tanpa hash password. Modul ini sengaja murni (tanpa import
 * `next/*` atau akses database) agar aman diimpor oleh service dan unit test.
 */
export type CachedSessionUser = Omit<User, "passwordHash">;

type CacheEntry = {
  user: CachedSessionUser;
  expiresAt: number;
};

const DEFAULT_TTL_MS = 30_000;
const MAX_ENTRIES = 500;

const authUserCache = new Map<string, CacheEntry>();

export function getCachedAuthUser(
  userId: string,
): CachedSessionUser | undefined {
  const entry = authUserCache.get(userId);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    authUserCache.delete(userId);
    return undefined;
  }
  return entry.user;
}

export function setCachedAuthUser(user: CachedSessionUser): void {
  if (authUserCache.has(user.id)) {
    authUserCache.delete(user.id);
  }
  while (authUserCache.size >= MAX_ENTRIES) {
    const oldestKey = authUserCache.keys().next().value;
    if (oldestKey === undefined) break;
    authUserCache.delete(oldestKey);
  }
  authUserCache.set(user.id, {
    user,
    expiresAt: Date.now() + DEFAULT_TTL_MS,
  });
}

export function invalidateAuthUserCache(userId?: string): void {
  if (userId === undefined) {
    authUserCache.clear();
    return;
  }
  authUserCache.delete(userId);
}
