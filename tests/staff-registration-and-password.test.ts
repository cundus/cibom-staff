// Unit test pendaftaran karyawan publik, wajib ganti password, dan reset
// password. Tanpa DB/server:
// node --import tsx --test tests/staff-registration-and-password.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { suggestUsername } from "../src/lib/normalize";
import {
  changePasswordSchema,
  staffRegistrationApproveSchema,
  staffRegistrationCreateSchema,
  staffRegistrationRejectSchema,
} from "../src/lib/validation";
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ENTITY_LABELS,
} from "../src/lib/audit-filters";

const AUDIT_SOURCE = readFileSync(
  path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../src/services/audit.ts",
  ),
  "utf8",
);

/** Ambil nama kunci dari objek konstanta di `src/services/audit.ts`. */
function auditKeys(blockName: string): string[] {
  const start = AUDIT_SOURCE.indexOf(`export const ${blockName} = {`);
  assert.ok(start >= 0, `${blockName} tidak ditemukan`);
  const end = AUDIT_SOURCE.indexOf("} as const;", start);
  assert.ok(end > start, `${blockName} tidak valid`);
  const block = AUDIT_SOURCE.slice(start, end);
  return [...block.matchAll(/^\s{2}([A-Z_]+):/gm)].map((match) => match[1]);
}

const validRegistration = {
  name: "Rina Kartika",
  phone: "081234567890",
  email: "rina@example.com",
};

function firstIssuePath(result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[] }[] };
}) {
  return result.success ? null : result.error?.issues[0]?.path.join(".");
}

test("staffRegistrationCreateSchema menerima pendaftaran valid & merapikan spasi", () => {
  const parsed = staffRegistrationCreateSchema.safeParse({
    name: "  Rina Kartika  ",
    phone: " 081234567890 ",
    email: "  Rina@Example.com ",
  });
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  assert.equal(parsed.data.name, "Rina Kartika");
  assert.equal(parsed.data.phone, "081234567890");
  assert.equal(parsed.data.email, "Rina@Example.com");
});

test("staffRegistrationCreateSchema menolak nama kosong", () => {
  const result = staffRegistrationCreateSchema.safeParse({
    ...validRegistration,
    name: "   ",
  });
  assert.equal(result.success, false);
  assert.equal(firstIssuePath(result), "name");
});

test("staffRegistrationCreateSchema menolak nomor HP kosong atau tidak valid", () => {
  const empty = staffRegistrationCreateSchema.safeParse({
    ...validRegistration,
    phone: "",
  });
  assert.equal(empty.success, false);
  assert.equal(firstIssuePath(empty), "phone");

  const invalid = staffRegistrationCreateSchema.safeParse({
    ...validRegistration,
    phone: "12345678",
  });
  assert.equal(invalid.success, false);
  assert.equal(firstIssuePath(invalid), "phone");
});

test("staffRegistrationCreateSchema menolak email kosong atau tidak valid", () => {
  const empty = staffRegistrationCreateSchema.safeParse({
    ...validRegistration,
    email: "",
  });
  assert.equal(empty.success, false);
  assert.equal(firstIssuePath(empty), "email");

  const invalid = staffRegistrationCreateSchema.safeParse({
    ...validRegistration,
    email: "bukan-email",
  });
  assert.equal(invalid.success, false);
  assert.equal(firstIssuePath(invalid), "email");
});

test("changePasswordSchema menerima password baru yang valid", () => {
  const result = changePasswordSchema.safeParse({
    newPassword: "rahasia123",
    confirmPassword: "rahasia123",
  });
  assert.equal(result.success, true);
});

test("changePasswordSchema menolak password awal 123456", () => {
  const result = changePasswordSchema.safeParse({
    newPassword: "123456",
    confirmPassword: "123456",
  });
  assert.equal(result.success, false);
  assert.equal(firstIssuePath(result), "newPassword");
});

test("changePasswordSchema menolak konfirmasi yang tidak cocok", () => {
  const result = changePasswordSchema.safeParse({
    newPassword: "rahasia123",
    confirmPassword: "rahasia124",
  });
  assert.equal(result.success, false);
  assert.equal(firstIssuePath(result), "confirmPassword");
});

test("changePasswordSchema menolak password kurang dari 6 karakter", () => {
  const result = changePasswordSchema.safeParse({
    newPassword: "abc12",
    confirmPassword: "abc12",
  });
  assert.equal(result.success, false);
  assert.equal(firstIssuePath(result), "newPassword");
});

test("staffRegistrationApproveSchema memakai role default STAFF_PENJUALAN", () => {
  const result = staffRegistrationApproveSchema.safeParse({
    username: "rina.kartika",
  });
  assert.equal(result.success, true);
  if (!result.success) return;
  assert.equal(result.data.role, "STAFF_PENJUALAN");

  const explicit = staffRegistrationApproveSchema.safeParse({
    username: "rina.kartika",
    role: "STAFF_PRODUKSI",
  });
  assert.equal(explicit.success, true);
  if (explicit.success) assert.equal(explicit.data.role, "STAFF_PRODUKSI");
});

test("staffRegistrationApproveSchema menolak username/role tidak valid", () => {
  const shortUsername = staffRegistrationApproveSchema.safeParse({
    username: "ri",
  });
  assert.equal(shortUsername.success, false);
  assert.equal(firstIssuePath(shortUsername), "username");

  const spacedUsername = staffRegistrationApproveSchema.safeParse({
    username: "rina kartika",
  });
  assert.equal(spacedUsername.success, false);
  assert.equal(firstIssuePath(spacedUsername), "username");

  const badRole = staffRegistrationApproveSchema.safeParse({
    username: "rina.kartika",
    role: "SUPERADMIN",
  });
  assert.equal(badRole.success, false);
  assert.equal(firstIssuePath(badRole), "role");
});

test("staffRegistrationRejectSchema mewajibkan alasan minimal 3 karakter", () => {
  const valid = staffRegistrationRejectSchema.safeParse({
    reason: "Data belum lengkap",
  });
  assert.equal(valid.success, true);

  const tooShort = staffRegistrationRejectSchema.safeParse({ reason: "ab" });
  assert.equal(tooShort.success, false);
  assert.equal(firstIssuePath(tooShort), "reason");

  const missing = staffRegistrationRejectSchema.safeParse({});
  assert.equal(missing.success, false);
  assert.equal(firstIssuePath(missing), "reason");
});

test("suggestUsername membentuk username aman dari nama & email", () => {
  assert.equal(suggestUsername("Rina Kartika"), "rina.kartika");
  assert.equal(suggestUsername("  Rina!!! Kartika  "), "rina.kartika");
  assert.equal(suggestUsername("Al", "al@example.com"), "alstaff");
  assert.equal(suggestUsername("Al", "alfredo@example.com"), "alfredo");
  assert.equal(suggestUsername("", ""), "staff");

  for (const name of ["Rina Kartika", "Al", "", "Budi (Produksi) 2"]) {
    assert.match(suggestUsername(name), /^[a-z0-9._]{3,30}$/);
  }
});

test("semua action audit baru punya label di AUDIT_ACTION_LABELS", () => {
  for (const action of [
    "STAFF_PASSWORD_RESET",
    "STAFF_PASSWORD_CHANGE",
    "STAFF_REGISTRATION_APPROVE",
    "STAFF_REGISTRATION_REJECT",
  ]) {
    assert.ok(AUDIT_ACTION_LABELS[action], `label ${action} tidak ada`);
  }
});

test("semua entity audit baru punya label di AUDIT_ENTITY_LABELS", () => {
  for (const entity of ["STAFF", "STAFF_REGISTRATION"]) {
    assert.ok(AUDIT_ENTITY_LABELS[entity], `label ${entity} tidak ada`);
  }
});

test("setiap action di AUDIT_ACTIONS terdaftar di AUDIT_ACTION_LABELS", () => {
  const actions = auditKeys("AUDIT_ACTIONS");
  assert.ok(actions.length > 4, "AUDIT_ACTIONS tidak terbaca");
  for (const action of actions) {
    assert.ok(
      AUDIT_ACTION_LABELS[action],
      `action ${action} belum punya label audit`,
    );
  }
});

test("setiap entity di AUDIT_ENTITY_TYPES terdaftar di AUDIT_ENTITY_LABELS", () => {
  const entities = auditKeys("AUDIT_ENTITY_TYPES");
  assert.ok(entities.length > 2, "AUDIT_ENTITY_TYPES tidak terbaca");
  for (const entity of entities) {
    assert.ok(
      AUDIT_ENTITY_LABELS[entity],
      `entity ${entity} belum punya label audit`,
    );
  }
});
