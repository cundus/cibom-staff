import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_AUDIT_PAGE_SIZE,
  SYSTEM_ACTOR_FILTER,
  parseAuditFilters,
} from "@/lib/audit-filters";

describe("parseAuditFilters", () => {
  it("mengembalikan default yang aman saat parameter kosong", () => {
    const state = parseAuditFilters({});
    assert.equal(state.fromKey, undefined);
    assert.equal(state.toKey, undefined);
    assert.equal(state.action, undefined);
    assert.equal(state.entityType, undefined);
    assert.equal(state.actorId, undefined);
    assert.equal(state.q, "");
    assert.equal(state.page, 1);
    assert.equal(state.pageSize, DEFAULT_AUDIT_PAGE_SIZE);
    assert.equal(state.offset, 0);
    assert.equal(state.hasActiveFilters, false);
    assert.equal(state.activeFilterCount, 0);
  });

  it("memvalidasi dan menukar rentang tanggal jika from > to", () => {
    const swapped = parseAuditFilters({
      from: "2026-12-10",
      to: "2026-12-01",
    });
    assert.equal(swapped.fromKey, "2026-12-01");
    assert.equal(swapped.toKey, "2026-12-10");
    assert.equal(swapped.hasActiveFilters, true);
    assert.equal(swapped.activeFilterCount, 1);

    const invalidDate = parseAuditFilters({
      from: "2026-02-31",
      to: "bukan-tanggal",
    });
    assert.equal(invalidDate.fromKey, undefined);
    assert.equal(invalidDate.toKey, undefined);
    assert.equal(invalidDate.hasActiveFilters, false);
  });

  it("memvalidasi action, entityType, dan actorId termasuk SYSTEM", () => {
    const uuid = "123e4567-e89b-12d3-a456-426614174000";
    const valid = parseAuditFilters({
      action: "SALE_VOID",
      entityType: "TRANSACTION",
      actorId: uuid,
    });
    assert.equal(valid.action, "SALE_VOID");
    assert.equal(valid.entityType, "TRANSACTION");
    assert.equal(valid.actorId, uuid);
    assert.equal(valid.activeFilterCount, 3);

    const systemActor = parseAuditFilters({ actorId: SYSTEM_ACTOR_FILTER });
    assert.equal(systemActor.actorId, SYSTEM_ACTOR_FILTER);
    assert.equal(systemActor.activeFilterCount, 1);

    const invalid = parseAuditFilters({
      action: "UNKNOWN_ACTION",
      entityType: "UNKNOWN_ENTITY",
      actorId: "not-a-uuid",
    });
    assert.equal(invalid.action, undefined);
    assert.equal(invalid.entityType, undefined);
    assert.equal(invalid.actorId, undefined);
    assert.equal(invalid.hasActiveFilters, false);
  });

  it("menormalkan pencarian q, page, pageSize, dan offset", () => {
    const longQuery = "a".repeat(150);
    const state = parseAuditFilters({
      q: `  ${longQuery}  `,
      page: "3",
      size: "50",
    });
    assert.equal(state.q.length, 100);
    assert.equal(state.page, 3);
    assert.equal(state.pageSize, 50);
    assert.equal(state.offset, 100);
    assert.equal(state.hasActiveFilters, true);
    assert.equal(state.activeFilterCount, 1);

    const invalidPaging = parseAuditFilters({
      page: "0",
      size: "999",
    });
    assert.equal(invalidPaging.page, 1);
    assert.equal(invalidPaging.pageSize, DEFAULT_AUDIT_PAGE_SIZE);
    assert.equal(invalidPaging.offset, 0);
  });
});
