export function normalizeUsername(value: string) {
  return value.trim().toLowerCase();
}

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

/** Normalize Indonesian mobile numbers to 62xxxxxxxxxx. */
export function normalizePhone(value: string): string | null {
  const digits = value.replace(/[^\d]/g, "");
  if (!digits) return null;

  let normalized = digits;
  if (normalized.startsWith("62")) {
    normalized = `62${normalized.slice(2)}`;
  } else if (normalized.startsWith("0")) {
    normalized = `62${normalized.slice(1)}`;
  } else if (normalized.startsWith("8")) {
    normalized = `62${normalized}`;
  }

  if (normalized.length < 10 || normalized.length > 15) return null;
  return normalized;
}

export function formatPhone(value: string | null) {
  if (!value) return "—";
  if (!value.startsWith("62")) return value;
  return `+${value.slice(0, 2)} ${value.slice(2, 5)}-${value.slice(5, 9)}-${value.slice(9)}`;
}

export function identifierParts(identifier: string) {
  const trimmed = identifier.trim();
  const isEmail = trimmed.includes("@");
  return {
    username: normalizeUsername(trimmed),
    email: isEmail ? normalizeEmail(trimmed) : null,
    phone: isEmail ? null : normalizePhone(trimmed),
    raw: trimmed,
  };
}
