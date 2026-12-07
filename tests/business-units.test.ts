// Unit test pondasi multi unit usaha (M01–M03): skema Zod & helper isolasi
// produk. Tanpa DB:
// node --import tsx --test tests/business-units.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  filterProductsForBusinessUnit,
  findIncompatibleProductsForBusinessUnit,
  isProductAllowedForBusinessUnit,
} from "../src/lib/business-units";
import {
  branchSchema,
  businessUnitSchema,
  businessUnitUpdateSchema,
  masterRequestCreateSchema,
  productSchema,
} from "../src/lib/validation";

const CIMOL_ID = "11111111-1111-4111-8111-111111111111";
const JASUKE_ID = "22222222-2222-4222-8222-222222222222";

test("businessUnitSchema menormalisasi kode uppercase & sortOrder default", () => {
  const parsed = businessUnitSchema.safeParse({
    code: " jasuke ",
    name: "Jasuke",
  });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.code, "JASUKE");
    assert.equal(parsed.data.sortOrder, 0);
  }

  const spaced = businessUnitSchema.safeParse({
    code: "unit baru",
    name: "Unit Baru",
    sortOrder: 9,
  });
  assert.equal(spaced.success, true);
  if (spaced.success) {
    assert.equal(spaced.data.code, "UNIT_BARU");
    assert.equal(spaced.data.sortOrder, 9);
  }
});

test("businessUnitSchema menolak kode ilegal & sortOrder tidak valid", () => {
  assert.equal(
    businessUnitSchema.safeParse({ code: "cimol!", name: "Cimol" }).success,
    false,
  );
  assert.equal(
    businessUnitSchema.safeParse({ code: "c", name: "Cimol" }).success,
    false,
  );
  assert.equal(
    businessUnitSchema.safeParse({
      code: "CIMOL",
      name: "Cimol",
      sortOrder: -1,
    }).success,
    false,
  );
  assert.equal(
    businessUnitSchema.safeParse({
      code: "CIMOL",
      name: "Cimol",
      sortOrder: 1.5,
    }).success,
    false,
  );
  assert.equal(
    businessUnitSchema.safeParse({
      code: "CIMOL",
      name: "Cimol",
      sortOrder: 10_000,
    }).success,
    false,
  );
});

test("businessUnitUpdateSchema mewajibkan isActive boolean", () => {
  assert.equal(
    businessUnitUpdateSchema.safeParse({
      code: "cimol",
      name: "Cimol",
      sortOrder: 0,
      isActive: true,
    }).success,
    true,
  );
  assert.equal(
    businessUnitUpdateSchema.safeParse({
      code: "cimol",
      name: "Cimol",
      sortOrder: 0,
    }).success,
    false,
  );
});

test("isProductAllowedForBusinessUnit: unit cocok, produk bersama, unit berbeda", () => {
  assert.equal(isProductAllowedForBusinessUnit(CIMOL_ID, CIMOL_ID), true);
  assert.equal(isProductAllowedForBusinessUnit(null, JASUKE_ID), true);
  assert.equal(isProductAllowedForBusinessUnit(CIMOL_ID, JASUKE_ID), false);
});

test("helper filter hanya menyisakan produk kompatibel + produk bersama", () => {
  const products = [
    {
      productId: "p-cimol",
      productName: "Cimol Original",
      businessUnitId: CIMOL_ID,
      businessUnitName: "Cimol",
    },
    {
      productId: "p-jasuke",
      productName: "Jasuke Original",
      businessUnitId: JASUKE_ID,
      businessUnitName: "Jasuke",
    },
    {
      productId: "p-shared",
      productName: "Air Mineral",
      businessUnitId: null,
      businessUnitName: null,
    },
  ];

  assert.deepEqual(
    findIncompatibleProductsForBusinessUnit(products, CIMOL_ID).map(
      (product) => product.productId,
    ),
    ["p-jasuke"],
  );

  assert.deepEqual(
    filterProductsForBusinessUnit(products, CIMOL_ID).map(
      (product) => product.productId,
    ),
    ["p-cimol", "p-shared"],
  );

  // Tanpa unit usaha (mis. alokasi Pintu 2), semua produk tetap tampil.
  assert.equal(filterProductsForBusinessUnit(products, null).length, 3);
});

test("branchSchema menerima businessUnitId UUID & mengosongkan string kosong", () => {
  const withUnit = branchSchema.safeParse({
    name: "Verbas Jasuke",
    address: "Outlet Jasuke Verbas",
    businessUnitId: JASUKE_ID,
  });
  assert.equal(withUnit.success, true);
  if (withUnit.success) {
    assert.equal(withUnit.data.businessUnitId, JASUKE_ID);
  }

  const empty = branchSchema.safeParse({
    name: "Mekarwangi",
    businessUnitId: "",
  });
  assert.equal(empty.success, true);
  if (empty.success) {
    assert.equal(empty.data.businessUnitId, undefined);
  }

  assert.equal(
    branchSchema.safeParse({
      name: "Mekarwangi",
      businessUnitId: "bukan-uuid",
    }).success,
    false,
  );
});

test("productSchema: null/kosong berarti produk bersama, UUID harus valid", () => {
  const shared = productSchema.safeParse({
    name: "Air Mineral",
    category: "Minuman",
    sellPrice: 4_000,
    businessUnitId: null,
  });
  assert.equal(shared.success, true);
  if (shared.success) {
    assert.equal(shared.data.businessUnitId, null);
    assert.equal(shared.data.hpp, 0);
  }

  const emptyIsShared = productSchema.safeParse({
    name: "Es Teh Jumbo",
    category: "Minuman",
    sellPrice: 5_000,
    businessUnitId: "",
  });
  assert.equal(emptyIsShared.success, true);
  if (emptyIsShared.success) {
    assert.equal(emptyIsShared.data.businessUnitId, null);
  }

  const jasuke = productSchema.safeParse({
    name: "Jasuke Original",
    category: "Lainnya",
    sellPrice: 10_000,
    businessUnitId: JASUKE_ID,
  });
  assert.equal(jasuke.success, true);

  assert.equal(
    productSchema.safeParse({
      name: "Jasuke Original",
      category: "Lainnya",
      sellPrice: 10_000,
      businessUnitId: "jasuke",
    }).success,
    false,
  );
});

test("masterRequestCreateSchema memvalidasi businessUnitId pada produk & cabang", () => {
  const productRequest = masterRequestCreateSchema.safeParse({
    type: "PRODUCT",
    name: "Jasuke Keju Lumer",
    category: "Lainnya",
    sellPrice: 15_000,
    businessUnitId: JASUKE_ID,
  });
  assert.equal(productRequest.success, true);
  if (productRequest.success) {
    assert.equal(productRequest.data.type, "PRODUCT");
    assert.equal(productRequest.data.businessUnitId, JASUKE_ID);
  }

  const sharedProductRequest = masterRequestCreateSchema.safeParse({
    type: "PRODUCT",
    name: "Air Mineral",
    category: "Minuman",
    sellPrice: 4_000,
    businessUnitId: null,
  });
  assert.equal(sharedProductRequest.success, true);

  const branchRequest = masterRequestCreateSchema.safeParse({
    type: "BRANCH",
    name: "Nopteng 01",
    address: "Outlet Cimol Nopteng",
    businessUnitId: CIMOL_ID,
  });
  assert.equal(branchRequest.success, true);
  if (branchRequest.success) {
    assert.equal(branchRequest.data.type, "BRANCH");
    assert.equal(branchRequest.data.businessUnitId, CIMOL_ID);
  }

  assert.equal(
    masterRequestCreateSchema.safeParse({
      type: "BRANCH",
      name: "Nopteng 01",
      businessUnitId: "cimol",
    }).success,
    false,
  );
});
