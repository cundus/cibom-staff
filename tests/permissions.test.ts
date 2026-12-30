// Unit tests run without a database:
// node --import tsx --test --test-name-pattern "permission|role|nav|schema|validation" tests/permissions.test.ts
// Integration tests require local PostgreSQL and skip automatically when unavailable:
// node --env-file=.env --import tsx --test tests/permissions.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  DEVELOPER_ONLY_PERMISSIONS,
  OWNER_LOCKED_PERMISSIONS,
  PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSION_META,
  ROLE_PERMISSIONS,
  USER_ROLES,
  assignableRolesFor,
  canManageUserRole,
  hasAnyPermission,
  hasPermission,
  homePathForRole,
  isPermissionLockedForRole,
  isPrivilegedRole,
  isRoleEditable,
  normalizeRolePermissions,
  type Permission,
  type Role,
} from "../src/lib/permissions";
import {
  getMobileNavForRole,
  getNavForRole,
  MOBILE_SLOTS,
} from "../src/lib/navigation";
import { staffCreateSchema, staffUpdateSchema } from "../src/lib/validation";
import { ServiceError } from "../src/services/errors";

const ADMIN_PERMISSIONS_EXPECTED: readonly Permission[] = [
  "production:view",
  "production:operate",
  "handover:manage",
  "schedule:manage",
  "inventory:view",
  "inventory:manage",
  "inventory:master",
  "admin:dashboard",
  "reports:view",
  "approvals:manage",
  "reversal:manage",
  "master:manage",
  "product_hpp:view",
  "product_hpp:edit",
  "finance:view",
  "finance:manage",
  "audit:view",
  "users:manage_staff",
];

const EXPECTED_PERMISSIONS: Record<Role, readonly Permission[]> = {
  STAFF_PENJUALAN: ["shift:operate"],
  STAFF_PRODUKSI: [
    "production:view",
    "production:operate",
    "handover:manage",
    "inventory:view",
  ],
  ADMIN: ADMIN_PERMISSIONS_EXPECTED,
  OWNER: [
    ...ADMIN_PERMISSIONS_EXPECTED,
    "users:manage_privileged",
    "roles:manage",
  ],
  DEVELOPER: [
    ...ADMIN_PERMISSIONS_EXPECTED,
    "users:manage_privileged",
    "roles:manage",
    "users:manage_developer",
    "system:developer",
  ],
};

const EXPECTED_MANAGE: Record<Role, readonly Role[]> = {
  STAFF_PENJUALAN: [],
  STAFF_PRODUKSI: [],
  ADMIN: ["STAFF_PENJUALAN", "STAFF_PRODUKSI"],
  OWNER: ["STAFF_PENJUALAN", "STAFF_PRODUKSI", "ADMIN", "OWNER"],
  DEVELOPER: [...USER_ROLES],
};

test("hasPermission & hasAnyPermission match the 5-role permission matrix", () => {
  for (const role of USER_ROLES) {
    const expected = EXPECTED_PERMISSIONS[role];
    for (const permission of PERMISSIONS) {
      assert.equal(
        hasPermission(role, permission),
        expected.includes(permission),
        `${role} / ${permission}`,
      );
    }

    assert.equal(hasAnyPermission(role, []), true, "empty list always allows");
    for (const permission of PERMISSIONS) {
      assert.equal(
        hasAnyPermission(role, [permission]),
        hasPermission(role, permission),
        `hasAnyPermission ${role} / ${permission}`,
      );
    }

    const all = hasAnyPermission(role, PERMISSIONS);
    assert.equal(all, expected.length > 0);
  }

  // Spot check the hierarchy: any ADMIN permission is held by OWNER/DEVELOPER.
  for (const permission of ADMIN_PERMISSIONS_EXPECTED) {
    assert.equal(hasPermission("OWNER", permission), true);
    assert.equal(hasPermission("DEVELOPER", permission), true);
  }
  assert.equal(hasPermission("OWNER", "users:manage_developer"), false);
  assert.equal(hasPermission("ADMIN", "users:manage_privileged"), false);
  assert.equal(hasPermission("STAFF_PENJUALAN", "reports:view"), false);
  assert.equal(hasPermission("STAFF_PRODUKSI", "shift:operate"), false);

  // roles:manage hanya diberikan ke OWNER/DEVELOPER, bukan ADMIN.
  assert.equal(hasPermission("OWNER", "roles:manage"), true);
  assert.equal(hasPermission("DEVELOPER", "roles:manage"), true);
  assert.equal(hasPermission("ADMIN", "roles:manage"), false);
});

test("canManageUserRole & assignableRolesFor follow the role hierarchy", () => {
  for (const actorRole of USER_ROLES) {
    for (const targetRole of USER_ROLES) {
      assert.equal(
        canManageUserRole(actorRole, targetRole),
        EXPECTED_MANAGE[actorRole].includes(targetRole),
        `${actorRole} manages ${targetRole}`,
      );
    }
    assert.deepEqual(assignableRolesFor(actorRole), EXPECTED_MANAGE[actorRole]);
  }

  assert.deepEqual(assignableRolesFor("ADMIN"), [
    "STAFF_PENJUALAN",
    "STAFF_PRODUKSI",
  ]);
  assert.equal(canManageUserRole("ADMIN", "OWNER"), false);
  assert.equal(canManageUserRole("ADMIN", "DEVELOPER"), false);
  assert.equal(canManageUserRole("OWNER", "DEVELOPER"), false);
  assert.equal(canManageUserRole("OWNER", "OWNER"), true);
  assert.equal(canManageUserRole("DEVELOPER", "DEVELOPER"), true);
});

test("homePathForRole & isPrivilegedRole map each role correctly", () => {
  assert.equal(homePathForRole("STAFF_PENJUALAN"), "/dashboard");
  assert.equal(homePathForRole("STAFF_PRODUKSI"), "/produksi");
  assert.equal(homePathForRole("ADMIN"), "/admin");
  assert.equal(homePathForRole("OWNER"), "/admin");
  assert.equal(homePathForRole("DEVELOPER"), "/admin");

  assert.equal(isPrivilegedRole("OWNER"), true);
  assert.equal(isPrivilegedRole("DEVELOPER"), true);
  assert.equal(isPrivilegedRole("ADMIN"), false);
  assert.equal(isPrivilegedRole("STAFF_PENJUALAN"), false);
  assert.equal(isPrivilegedRole("STAFF_PRODUKSI"), false);
});

test("PERMISSION_META & PERMISSION_GROUPS cover every permission exactly once", () => {
  const grouped = Object.values(PERMISSION_GROUPS).flat();
  assert.equal(
    new Set(PERMISSIONS).size,
    PERMISSIONS.length,
    "PERMISSIONS has no duplicates",
  );
  assert.equal(
    new Set(grouped).size,
    PERMISSIONS.length,
    "every permission belongs to exactly one group entry",
  );

  for (const permission of PERMISSIONS) {
    assert.ok(grouped.includes(permission), `${permission} ada di grup`);
    const meta = PERMISSION_META[permission];
    assert.ok(meta, `${permission} punya metadata`);
    assert.ok(meta.label.trim().length > 0, `${permission} punya label`);
    assert.ok(
      meta.description.trim().length > 0,
      `${permission} punya deskripsi`,
    );
    assert.ok(meta.group in PERMISSION_GROUPS, `${permission} punya grup valid`);
    assert.ok(
      PERMISSION_GROUPS[meta.group].includes(permission),
      `${permission} cocok dengan grup metadatanya`,
    );
  }

  assert.ok(PERMISSION_META["roles:manage"]);
  assert.ok(PERMISSION_GROUPS["Akun & Sistem"].includes("roles:manage"));
});

test("role editability, lock rules and normalization keep the system safe", () => {
  assert.equal(isRoleEditable("DEVELOPER"), false);
  for (const role of ["STAFF_PENJUALAN", "STAFF_PRODUKSI", "ADMIN", "OWNER"]) {
    assert.equal(isRoleEditable(role as Role), true, `${role} editable`);
  }

  for (const permission of PERMISSIONS) {
    assert.equal(
      isPermissionLockedForRole("DEVELOPER", permission),
      "always_on",
      `DEVELOPER ${permission}`,
    );
  }
  for (const permission of DEVELOPER_ONLY_PERMISSIONS) {
    assert.equal(
      isPermissionLockedForRole("ADMIN", permission),
      "always_off",
    );
    assert.equal(
      isPermissionLockedForRole("OWNER", permission),
      "always_off",
    );
  }
  for (const permission of OWNER_LOCKED_PERMISSIONS) {
    assert.equal(
      isPermissionLockedForRole("OWNER", permission),
      "always_on",
      `OWNER ${permission}`,
    );
  }
  assert.equal(
    isPermissionLockedForRole("OWNER", "shift:operate"),
    null,
  );
  assert.equal(isPermissionLockedForRole("ADMIN", "roles:manage"), null);

  assert.deepEqual(normalizeRolePermissions("DEVELOPER", []), [
    ...PERMISSIONS,
  ]);

  assert.deepEqual(
    normalizeRolePermissions("ADMIN", [
      "system:developer",
      "users:manage_developer",
      "finance:view",
      "finance:view",
      "shift:operate",
    ]),
    ["shift:operate", "finance:view"],
    "duplikat, permission khusus Developer, dan urutan dinormalisasi",
  );

  const owner = normalizeRolePermissions("OWNER", ["shift:operate"]);
  for (const permission of OWNER_LOCKED_PERMISSIONS) {
    assert.ok(owner.includes(permission), `OWNER tetap punya ${permission}`);
  }
  assert.ok(owner.includes("shift:operate"));
  assert.ok(!owner.includes("system:developer"));
  assert.deepEqual(
    owner,
    PERMISSIONS.filter(
      (permission) =>
        permission === "shift:operate" ||
        OWNER_LOCKED_PERMISSIONS.includes(permission),
    ),
  );
});

test("hasPermission, role management and navigation accept DB permission overrides", () => {
  assert.equal(hasPermission("ADMIN", "finance:view", []), false);
  assert.equal(
    hasPermission("ADMIN", "finance:view", ["finance:view"]),
    true,
  );
  assert.equal(
    hasAnyPermission("ADMIN", ["finance:view", "reports:view"], ["reports:view"]),
    true,
  );
  assert.equal(
    hasAnyPermission("ADMIN", ["finance:view", "reports:view"], []),
    false,
  );

  assert.equal(canManageUserRole("ADMIN", "OWNER"), false);
  assert.equal(
    canManageUserRole("ADMIN", "OWNER", ["users:manage_privileged"]),
    true,
  );
  const elevatedAdmin = [
    "users:manage_privileged",
    "users:manage_staff",
  ] as const;
  assert.deepEqual(assignableRolesFor("ADMIN", elevatedAdmin), [
    "STAFF_PENJUALAN",
    "STAFF_PRODUKSI",
    "ADMIN",
    "OWNER",
  ]);

  const restrictedAdmin = getNavForRole("ADMIN", ["roles:manage", "audit:view"]);
  const hrefs = restrictedAdmin.flatMap((group) =>
    group.items.map((item) => item.href),
  );
  assert.ok(hrefs.includes("/admin/role"));
  assert.ok(hrefs.includes("/admin/audit"));
  assert.ok(!hrefs.includes("/admin/keuangan"));
  assert.ok(!hrefs.includes("/admin"));

  const roleMobile = getMobileNavForRole("ADMIN", ["roles:manage"]);
  assert.ok(roleMobile.primary.length <= MOBILE_SLOTS);
});

test("getNavForRole & getMobileNavForRole expose the right menus and mobile nav slots", () => {
  const topLevelHrefs = (role: Role) =>
    getNavForRole(role).flatMap((group) => group.items.map((item) => item.href));

  const salesHrefs = topLevelHrefs("STAFF_PENJUALAN");
  assert.ok(salesHrefs.includes("/shift"));
  assert.ok(!salesHrefs.includes("/produksi"));
  assert.ok(!salesHrefs.includes("/admin/keuangan"));

  const productionHrefs = topLevelHrefs("STAFF_PRODUKSI");
  assert.ok(productionHrefs.includes("/produksi"));
  assert.ok(productionHrefs.includes("/admin/produksi/bahan-baku"));
  assert.ok(productionHrefs.includes("/admin/produksi/stok"));
  assert.ok(!salesHrefs.includes("/admin/produksi/stok"));
  assert.ok(productionHrefs.includes("/admin/produksi/stok-barang"));
  assert.ok(!salesHrefs.includes("/admin/produksi/stok-barang"));

  // Menu Produksi hanya berisi kegiatan produksi; stok punya grup sendiri.
  const groupHrefs = (id: string) =>
    getNavForRole("OWNER")
      .find((group) => group.id === id)
      ?.items.map((item) => item.href);
  assert.deepEqual(groupHrefs("produksi"), [
    "/produksi",
    "/produksi/permintaan",
    "/produksi/serah-terima",
    "/admin/produksi/adonan",
  ]);
  assert.ok(!productionHrefs.includes("/admin/produksi/permintaan"));
  assert.deepEqual(groupHrefs("stok"), [
    "/admin/produksi/permintaan",
    "/admin/produksi/permintaan-gerobak",
    "/admin/produksi/stok",
    "/admin/produksi/stok-barang",
    "/admin/produksi/pembelian",
    "/admin/alokasi-stok",
    "/admin/produksi/kartu-stok",
  ]);
  assert.ok(!productionHrefs.includes("/shift"));
  assert.ok(!productionHrefs.includes("/admin/keuangan"));

  for (const role of ["ADMIN", "OWNER", "DEVELOPER"] as const) {
    const hrefs = topLevelHrefs(role);
    assert.ok(hrefs.includes("/admin/keuangan"), `${role} sees keuangan`);
    assert.ok(hrefs.includes("/produksi"), `${role} sees produksi`);
    assert.ok(!hrefs.includes("/shift"), `${role} cannot operate shift`);
  }

  for (const role of USER_ROLES) {
    const { primary, needsMenu } = getMobileNavForRole(role);
    assert.ok(
      primary.length <= MOBILE_SLOTS,
      `${role} fits the ${MOBILE_SLOTS}-slot mobile bar`,
    );
    if (needsMenu) {
      assert.ok(
        primary.length <= MOBILE_SLOTS - 1,
        `${role} leaves a slot for the Menu button`,
      );
    }
    assert.equal(
      new Set(primary.map((item) => item.href)).size,
      primary.length,
      `${role} has no duplicate mobile slots`,
    );
  }

  const salesMobile = getMobileNavForRole("STAFF_PENJUALAN");
  assert.equal(salesMobile.needsMenu, false);
  assert.ok(salesMobile.primary.some((item) => item.href === "/shift"));

  const productionMobile = getMobileNavForRole("STAFF_PRODUKSI");
  assert.ok(productionMobile.primary.some((item) => item.href === "/produksi"));
  assert.ok(productionMobile.primary.length <= MOBILE_SLOTS);

  const adminMobile = getMobileNavForRole("ADMIN");
  assert.equal(adminMobile.needsMenu, true);
  assert.ok(
    !adminMobile.primary.some((item) => item.href === "/admin/keuangan"),
    "keuangan stays in the Menu sheet, not the bottom bar",
  );
});

test("staffCreateSchema & staffUpdateSchema validate the role field", () => {
  const baseCreate = {
    name: "Rina Kartika",
    username: "rina",
    password: "rahasia123",
  };

  const defaulted = staffCreateSchema.safeParse(baseCreate);
  assert.equal(defaulted.success, true);
  if (defaulted.success) {
    assert.equal(defaulted.data.role, "STAFF_PENJUALAN");
  }

  for (const role of USER_ROLES) {
    const parsed = staffCreateSchema.safeParse({ ...baseCreate, role });
    assert.equal(parsed.success, true, `create accepts ${role}`);
    if (parsed.success) assert.equal(parsed.data.role, role);
  }

  assert.equal(
    staffCreateSchema.safeParse({ ...baseCreate, role: "STAFF" }).success,
    false,
    "legacy STAFF role is rejected",
  );
  assert.equal(
    staffCreateSchema.safeParse({ ...baseCreate, role: "SUPERUSER" }).success,
    false,
  );

  const baseUpdate = {
    name: "Rina Kartika",
    username: "rina",
    isActive: true,
  };

  const withoutRole = staffUpdateSchema.safeParse(baseUpdate);
  assert.equal(withoutRole.success, true);
  if (withoutRole.success) assert.equal(withoutRole.data.role, undefined);

  for (const role of USER_ROLES) {
    const parsed = staffUpdateSchema.safeParse({ ...baseUpdate, role });
    assert.equal(parsed.success, true, `update accepts ${role}`);
    if (parsed.success) assert.equal(parsed.data.role, role);
  }

  assert.equal(
    staffUpdateSchema.safeParse({ ...baseUpdate, role: "STAFF" }).success,
    false,
  );
});

/**
 * Integration coverage uses the service layer directly so it only needs a local
 * PostgreSQL instance (no dev server). Tests skip themselves when the database
 * is unreachable, matching the rest of `tests/`.
 */
test("role permission integration: update, normalize, audit, reset and developer guard", async (t) => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    t.skip("DATABASE_URL tidak diset");
    return;
  }
  if (new URL(databaseUrl).hostname !== "localhost") {
    t.skip("Integration test hanya berjalan di database lokal");
    return;
  }

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await pool.query("select 1");
  } catch {
    await pool.end();
    t.skip("PostgreSQL lokal tidak aktif");
    return;
  }

  const { rows: [tableRow] } = await pool.query<{ reg: string | null }>(
    "SELECT to_regclass('public.role_permissions')::text AS reg",
  );
  if (!tableRow?.reg) {
    await pool.end();
    t.skip("Tabel role_permissions belum dimigrasi");
    return;
  }

  const actorId = randomUUID();
  const username = `role_perm_${actorId.slice(0, 8)}`;
  let original: {
    permissions: Permission[];
    updated_at: Date | null;
    updated_by_id: string | null;
  } | null = null;

  try {
    const { rows: [existing] } = await pool.query(
      `SELECT permissions, updated_at, updated_by_id
         FROM role_permissions
        WHERE role = 'ADMIN'`,
    );
    original = existing ?? null;

    await pool.query(
      `INSERT INTO users (id, name, username, password_hash, role)
       VALUES ($1::uuid, 'Role Permission QA', $2, 'unused', 'DEVELOPER')`,
      [actorId, username],
    );

    const { updateRolePermissions, resetRolePermissions } = await import(
      "../src/services/role-permissions"
    );

    const isStatus = (status: number) => (error: unknown) =>
      error instanceof ServiceError && error.status === status;

    const updated = await updateRolePermissions(
      "ADMIN",
      [
        "finance:view",
        "system:developer",
        "finance:view",
        "shift:operate",
      ],
      { id: actorId, role: "DEVELOPER" },
    );
    assert.deepEqual(updated.permissions, ["shift:operate", "finance:view"]);

    const { rows: [stored] } = await pool.query(
      "SELECT permissions, updated_by_id FROM role_permissions WHERE role = 'ADMIN'",
    );
    assert.deepEqual(stored.permissions, ["shift:operate", "finance:view"]);
    assert.equal(stored.updated_by_id, actorId);

    const { rows: [updateAudit] } = await pool.query(
      `SELECT action, entity_type, entity_id, before, after
         FROM audit_logs
        WHERE actor_id = $1 AND entity_id = 'ADMIN'
        ORDER BY created_at DESC
        LIMIT 1`,
      [actorId],
    );
    assert.equal(updateAudit.action, "ROLE_PERMISSION_UPDATE");
    assert.equal(updateAudit.entity_type, "ROLE_PERMISSION");
    assert.equal(updateAudit.entity_id, "ADMIN");
    assert.deepEqual(updateAudit.after.permissions, [
      "shift:operate",
      "finance:view",
    ]);

    await assert.rejects(
      () =>
        updateRolePermissions("DEVELOPER", ["shift:operate"], {
          id: actorId,
          role: "DEVELOPER",
        }),
      isStatus(400),
    );

    const reset = await resetRolePermissions("ADMIN", {
      id: actorId,
      role: "DEVELOPER",
    });
    assert.deepEqual(
      reset.permissions,
      normalizeRolePermissions("ADMIN", ROLE_PERMISSIONS.ADMIN),
    );

    const { rows: remaining } = await pool.query(
      "SELECT 1 FROM role_permissions WHERE role = 'ADMIN'",
    );
    assert.equal(remaining.length, 0);

    const { rows: [resetAudit] } = await pool.query(
      `SELECT action FROM audit_logs
        WHERE actor_id = $1 AND entity_id = 'ADMIN'
        ORDER BY created_at DESC
        LIMIT 1`,
      [actorId],
    );
    assert.equal(resetAudit.action, "ROLE_PERMISSION_RESET");
  } finally {
    try {
      await pool.query("DELETE FROM role_permissions WHERE role = 'ADMIN'");
      if (original) {
        await pool.query(
          `INSERT INTO role_permissions (role, permissions, updated_at, updated_by_id)
           VALUES ('ADMIN', $1, COALESCE($2, now()), $3)`,
          [original.permissions, original.updated_at, original.updated_by_id],
        );
      }
      await pool.query("DELETE FROM audit_logs WHERE actor_id = $1", [actorId]);
      await pool.query("DELETE FROM users WHERE id = $1", [actorId]);
    } finally {
      await pool.end();
    }
  }
});

test("staff role hierarchy integration: create, update, revoke and last-owner guard", async (t) => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    t.skip("DATABASE_URL tidak diset");
    return;
  }
  if (new URL(databaseUrl).hostname !== "localhost") {
    t.skip("Integration test hanya berjalan di database lokal");
    return;
  }

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await pool.query("select 1");
  } catch {
    await pool.end();
    t.skip("PostgreSQL lokal tidak aktif");
    return;
  }

  // A stale local database must skip rather than fail: the 5-role enum is
  // installed by migrations 0020 & 0021.
  const { rows: enumRows } = await pool.query<{ enumlabel: string }>(
    `select e.enumlabel
       from pg_enum e
       join pg_type t on t.oid = e.enumtypid
      where t.typname = 'user_role'`,
  );
  const enumValues = new Set(enumRows.map((row) => row.enumlabel));
  if (!USER_ROLES.every((role) => enumValues.has(role))) {
    await pool.end();
    t.skip("Database lokal belum dimigrasi ke enum 5 role");
    return;
  }

  const { createStaff, updateStaff, revokeStaffSessions } = await import(
    "../src/services/staff"
  );

  const suffix = randomUUID().slice(0, 8);
  let sequence = 0;
  const createdIds: string[] = [];

  async function insertUser(role: Role, isActive = true) {
    const id = randomUUID();
    const username = `perm_${suffix}_${sequence++}`;
    await pool.query(
      `INSERT INTO users (id, name, username, password_hash, role, is_active)
       VALUES ($1::uuid, $2, $3, 'unused', $4, $5)`,
      [id, `Perm ${role}`, username, role, isActive],
    );
    createdIds.push(id);
    return { id, username, role };
  }

  function uniqueUsername(label: string) {
    return `perm_${suffix}_${label}_${sequence++}`;
  }

  function createInput(role: Role, label: string) {
    return {
      name: `Perm ${label}`,
      username: uniqueUsername(label),
      email: undefined,
      phone: undefined,
      password: "rahasia123",
      role,
    };
  }

  type StaffUpdateInput = {
    name: string;
    username: string;
    email: string | undefined;
    phone: string | undefined;
    password: string | undefined;
    isActive: boolean;
    role?: Role;
  };

  function updateInput(
    user: { username: string },
    overrides: Partial<StaffUpdateInput> = {},
  ): StaffUpdateInput {
    return {
      name: `Perm ${user.username}`,
      username: user.username,
      email: undefined,
      phone: undefined,
      password: undefined,
      isActive: true,
      ...overrides,
    };
  }

  const isStatus = (status: number) => (error: unknown) =>
    error instanceof ServiceError && error.status === status;

  try {
    const admin = await insertUser("ADMIN");
    const owner = await insertUser("OWNER");
    const developer = await insertUser("DEVELOPER");
    const salesStaff = await insertUser("STAFF_PENJUALAN");

    // ADMIN can create staff-level accounts but not privileged ones.
    const createdByAdmin = await createStaff(
      createInput("STAFF_PRODUKSI", "produksi"),
      { id: admin.id, role: admin.role },
    );
    createdIds.push(createdByAdmin.id);
    assert.equal(createdByAdmin.role, "STAFF_PRODUKSI");

    await assert.rejects(
      () =>
        createStaff(createInput("OWNER", "owner_denied"), {
          id: admin.id,
          role: admin.role,
        }),
      isStatus(403),
    );
    await assert.rejects(
      () =>
        createStaff(createInput("DEVELOPER", "dev_denied"), {
          id: admin.id,
          role: admin.role,
        }),
      isStatus(403),
    );

    // OWNER can manage ADMIN/OWNER but not DEVELOPER.
    const createdAdmin = await createStaff(createInput("ADMIN", "admin"), {
      id: owner.id,
      role: owner.role,
    });
    createdIds.push(createdAdmin.id);
    assert.equal(createdAdmin.role, "ADMIN");

    const createdOwner = await createStaff(createInput("OWNER", "owner2"), {
      id: owner.id,
      role: owner.role,
    });
    createdIds.push(createdOwner.id);
    assert.equal(createdOwner.role, "OWNER");

    await assert.rejects(
      () =>
        createStaff(createInput("DEVELOPER", "dev_denied2"), {
          id: owner.id,
          role: owner.role,
        }),
      isStatus(403),
    );

    // DEVELOPER can create every role, including DEVELOPER.
    for (const role of USER_ROLES) {
      const created = await createStaff(createInput(role, `dev_${role}`), {
        id: developer.id,
        role: developer.role,
      });
      createdIds.push(created.id);
      assert.equal(created.role, role);
    }

    // Update hierarchy: ADMIN cannot touch OWNER; OWNER cannot touch DEVELOPER;
    // DEVELOPER can touch OWNER.
    await assert.rejects(
      () =>
        updateStaff(owner.id, updateInput(owner), {
          id: admin.id,
          role: admin.role,
        }),
      isStatus(403),
    );
    await assert.rejects(
      () =>
        updateStaff(developer.id, updateInput(developer), {
          id: owner.id,
          role: owner.role,
        }),
      isStatus(403),
    );

    const ownerEdited = await updateStaff(
      owner.id,
      updateInput(owner, { name: "Owner Diubah" }),
      { id: developer.id, role: developer.role },
    );
    assert.equal(ownerEdited.name, "Owner Diubah");

    // Changing a staff role bumps sessionVersion and writes an audit log.
    const roleChanged = await updateStaff(
      salesStaff.id,
      updateInput(salesStaff, { role: "STAFF_PRODUKSI" }),
      { id: admin.id, role: admin.role },
    );
    assert.equal(roleChanged.role, "STAFF_PRODUKSI");

    const { rows: [roleRow] } = await pool.query(
      "SELECT session_version FROM users WHERE id = $1",
      [salesStaff.id],
    );
    assert.equal(roleRow.session_version, 1);

    const { rows: [roleAudit] } = await pool.query(
      `SELECT reason, before, after
         FROM audit_logs
        WHERE entity_id = $1 AND action = 'STAFF_UPDATE'
        ORDER BY created_at DESC
        LIMIT 1`,
      [salesStaff.id],
    );
    assert.ok(roleAudit);
    assert.equal(roleAudit.reason, "Ubah role akun staff");
    assert.equal(roleAudit.before.role, "STAFF_PENJUALAN");
    assert.equal(roleAudit.after.role, "STAFF_PRODUKSI");
    assert.equal(roleAudit.after.sessionVersion, 1);

    // Self-protection: an actor cannot demote or deactivate their own account.
    await assert.rejects(
      () =>
        updateStaff(
          developer.id,
          updateInput(developer, { role: "OWNER" }),
          { id: developer.id, role: developer.role },
        ),
      isStatus(400),
    );
    await assert.rejects(
      () =>
        updateStaff(
          developer.id,
          updateInput(developer, { isActive: false }),
          { id: developer.id, role: developer.role },
        ),
      isStatus(400),
    );

    // Revoke hierarchy mirrors update hierarchy.
    await assert.rejects(
      () => revokeStaffSessions(owner.id, { id: admin.id, role: admin.role }),
      isStatus(403),
    );

    const { rows: [ownerBeforeRevoke] } = await pool.query(
      "SELECT session_version FROM users WHERE id = $1",
      [owner.id],
    );
    await revokeStaffSessions(owner.id, {
      id: developer.id,
      role: developer.role,
    });
    const { rows: [ownerAfterRevoke] } = await pool.query(
      "SELECT session_version FROM users WHERE id = $1",
      [owner.id],
    );
    assert.equal(
      ownerAfterRevoke.session_version,
      ownerBeforeRevoke.session_version + 1,
    );
    const { rows: [revokeAudit] } = await pool.query(
      `SELECT reason FROM audit_logs
        WHERE entity_id = $1 AND action = 'STAFF_SESSIONS_REVOKE'
        ORDER BY created_at DESC LIMIT 1`,
      [owner.id],
    );
    assert.equal(revokeAudit.reason, "Cabut semua sesi staff");

    // Last active OWNER/DEVELOPER guard: temporarily park every other
    // privileged account so the target is the only active one, then use an
    // inactive DEVELOPER actor (the service checks the role, not the session).
    const guardTarget = await insertUser("OWNER");
    const inactiveDeveloperActor = await insertUser("DEVELOPER", false);

    const { rows: parkedPrivileged } = await pool.query(
      `UPDATE users SET is_active = false
        WHERE role IN ('OWNER', 'DEVELOPER')
          AND is_active = true
          AND id <> $1::uuid
      RETURNING id`,
      [guardTarget.id],
    );
    try {
      await assert.rejects(
        () =>
          updateStaff(
            guardTarget.id,
            updateInput(guardTarget, { isActive: false }),
            { id: inactiveDeveloperActor.id, role: "DEVELOPER" },
          ),
        isStatus(409),
      );
    } finally {
      if (parkedPrivileged.length > 0) {
        await pool.query(
          "UPDATE users SET is_active = true WHERE id = ANY($1::uuid[])",
          [parkedPrivileged.map((row: { id: string }) => row.id)],
        );
      }
    }
  } finally {
    try {
      if (createdIds.length > 0) {
        await pool.query(
          "DELETE FROM audit_logs WHERE actor_id = ANY($1::uuid[]) OR entity_id = ANY($1::text[])",
          [createdIds],
        );
        await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
          createdIds,
        ]);
      }
    } finally {
      await pool.end();
    }
  }
});
