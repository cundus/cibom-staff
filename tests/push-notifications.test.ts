// Bagian database butuh PostgreSQL lokal; otomatis skip bila tidak tersedia.
// node --env-file=.env --import tsx --test tests/push-notifications.test.ts
import assert from "node:assert/strict";
import { createECDH, randomUUID } from "node:crypto";
import test from "node:test";
import { eq, inArray } from "drizzle-orm";
import { jakartaDateKey } from "../src/lib/format";
import { isAllowedPushEndpoint } from "../src/lib/push-endpoint";
import { pushSubscriptionSchema } from "../src/lib/validation";
import { vapidKeys, type PushPayload } from "../src/lib/web-push";

const SECRET = "rahasia-uji-yang-panjangnya-lebih-dari-32";
const KEYS = { p256dh: "B".padEnd(87, "x"), auth: "a".repeat(22) };

test("hanya alamat layanan push resmi yang diterima", () => {
  for (const url of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-sg2p.notify.windows.com/w/?token=abc",
    "https://web.push.apple.com/abc",
  ]) {
    assert.ok(isAllowedPushEndpoint(url), url);
  }
  for (const url of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/x",
    "https://fcm.googleapis.com.jahat.id/x",
    "https://fcm.googleapis.com@jahat.id/x",
    "https://jahatpush.apple.com.id/x",
    "https://localhost/x",
    "bukan alamat",
  ]) {
    assert.ok(!isAllowedPushEndpoint(url), url);
  }
  const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
  assert.ok(pushSubscriptionSchema.safeParse({ endpoint, keys: KEYS }).success);
  assert.ok(
    !pushSubscriptionSchema.safeParse({
      endpoint,
      keys: { ...KEYS, auth: "pendek" },
    }).success,
  );
});

test("kunci pengirim tetap sama untuk rahasia yang sama dan valid", () => {
  const keys = vapidKeys(SECRET);
  assert.deepEqual(vapidKeys(SECRET), keys);
  assert.notEqual(vapidKeys(`${SECRET}!`).publicKey, keys.publicKey);
  assert.equal(Buffer.from(keys.publicKey, "base64url").length, 65);
  assert.equal(Buffer.from(keys.privateKey, "base64url").length, 32);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(keys.privateKey, "base64url");
  assert.equal(ecdh.getPublicKey("base64url"), keys.publicKey);
  assert.throws(() => vapidKeys("pendek"));
});

const databaseUrl = process.env.DATABASE_URL;
const isLocal =
  databaseUrl &&
  ["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname);

test("penerima dan isi notifikasi", async (t) => {
  if (!isLocal) {
    t.skip("Hanya berjalan di database lokal");
    return;
  }
  const { db, pool } = await import("../src/db");
  const s = await import("../src/db/schema");
  try {
    await db
      .select({ id: s.pushSubscriptions.id })
      .from(s.pushSubscriptions)
      .limit(1);
  } catch {
    t.skip("Database lokal belum dimigrasi");
    return;
  }
  const push = await import("../src/services/push-subscriptions");
  const notif = await import("../src/services/admin-notifications");
  const staffNotif = await import("../src/services/staff-notifications");

  const tag = `ZZ ${randomUUID().slice(0, 8)}`;
  const [owner, admin, staff, productionStaff] = await db
    .insert(s.users)
    .values(
      (["OWNER", "ADMIN", "STAFF_PENJUALAN", "STAFF_PRODUKSI"] as const).map(
        (role) => ({
          name: `${tag} ${role}`,
          username: `zz-${randomUUID().slice(0, 8)}`,
          passwordHash: "x",
          role,
        }),
      ),
    )
    .returning();
  const endpoint = (name: string) =>
    `https://fcm.googleapis.com/fcm/send/${tag.slice(3)}-${name}`;
  const device = (name: string) => ({ endpoint: endpoint(name), keys: KEYS });
  const payload: PushPayload = { title: "t", body: "b", url: "/", tag: "x" };

  /** Kirim ke semua penerima dan kembalikan perangkat uji yang dituju. */
  async function recipients(gone: string[] = []) {
    const sent: string[] = [];
    await push.pushToAdmins(payload, ["inventory:manage"], async (target) => {
      if (target.endpoint.includes(tag.slice(3))) {
        sent.push(target.endpoint.split("-").at(-1)!);
      }
      return gone.some((name) => target.endpoint === endpoint(name))
        ? "gone"
        : "sent";
    });
    return sent.sort();
  }

  const cleanups: (() => Promise<unknown>)[] = [
    () =>
      db
        .delete(s.users)
        .where(
          inArray(s.users.id, [
            owner.id,
            admin.id,
            staff.id,
            productionStaff.id,
          ]),
        ),
  ];
  t.after(async () => {
    for (const cleanup of cleanups.reverse()) await cleanup();
    await pool.end();
  });

  await t.test(
    "staff penjualan boleh aktifkan notifikasi, staff produksi ditolak",
    async () => {
      await push.savePushSubscription(owner.id, device("o1"));
      await push.savePushSubscription(owner.id, device("o2"));
      await push.savePushSubscription(admin.id, device("a1"));
      await push.savePushSubscription(staff.id, device("s1"));
      // Dapur dikabari serah terima, tetapi tidak menerima kiriman admin.
      await push.savePushSubscription(productionStaff.id, device("p1"));
      assert.equal(push.canReceivePush("STAFF_PENJUALAN"), true);
      assert.equal(push.canReceivePush("STAFF_PRODUKSI"), true);
      assert.equal(push.canReceivePush("DEVELOPER"), false);
      assert.equal(push.isAdminPushRole("STAFF_PENJUALAN"), false);
      assert.equal(push.isAdminPushRole("OWNER"), true);
      assert.equal(push.isAdminPushRole("ADMIN"), true);
      // Kiriman admin tetap hanya ke owner/admin, bukan staff penjualan.
      assert.deepEqual(await recipients(), ["a1", "o1", "o2"]);
    },
  );

  await t.test("izin yang dicabut di HP dihapus dari daftar", async () => {
    assert.deepEqual(await recipients(["o2"]), ["a1", "o1", "o2"]);
    assert.deepEqual(await recipients(), ["a1", "o1"]);
  });

  await t.test("akun nonaktif dan sesi yang dikeluarkan berhenti", async () => {
    await db
      .update(s.users)
      .set({ isActive: false })
      .where(eq(s.users.id, admin.id));
    assert.deepEqual(await recipients(), ["o1"]);
    await db
      .update(s.users)
      .set({ isActive: true, sessionVersion: 1 })
      .where(eq(s.users.id, admin.id));
    assert.deepEqual(await recipients(), ["o1"]);
    // Login lagi di HP yang sama mengaktifkannya kembali.
    assert.equal(await push.syncPushSubscription(admin, device("a1")), true);
    assert.deepEqual(await recipients(), ["a1", "o1"]);
  });

  await t.test("HP yang dipakai akun lain berhenti menerima", async () => {
    assert.equal(await push.syncPushSubscription(staff, device("a1")), false);
    assert.deepEqual(await recipients(), ["o1"]);
    assert.equal(await push.syncPushSubscription(admin, device("a1")), false);
    await push.deletePushSubscription(endpoint("o1"));
    assert.deepEqual(await recipients(), []);
  });

  await t.test("tombol tes hanya ke perangkat sendiri", async () => {
    await push.savePushSubscription(owner.id, device("o1"));
    const sent: PushPayload[] = [];
    await push.sendTestPush(owner.id, endpoint("o1"), async (_, content) => {
      sent.push(content);
      return "sent";
    });
    assert.equal(sent.length, 1);
    assert.equal(
      sent[0]?.body,
      "Berhasil. Notifikasi penting akan muncul seperti ini.",
    );
    await assert.rejects(
      push.sendTestPush(admin.id, endpoint("o1"), async () => "sent"),
      { status: 410 },
    );
    await assert.rejects(
      push.sendTestPush(owner.id, endpoint("o1"), async () => "failed"),
      { status: 502 },
    );
  });

  await t.test("isi notifikasi permintaan gerobak dan selisih", async () => {
    const [unit] = await db
      .insert(s.businessUnits)
      .values({ code: tag, name: tag })
      .returning();
    const [branch] = await db
      .insert(s.branches)
      .values({ name: `${tag} Cabang`, businessUnitId: unit.id })
      .returning();
    const [shift] = await db
      .insert(s.shifts)
      .values({ staffId: staff.id, branchId: branch.id, openingCash: 0 })
      .returning();
    const products = await db
      .insert(s.products)
      .values(
        [1, 2, 3, 4].map((n) => ({
          name: `${tag} P${n}`,
          sellPrice: 1000,
          hpp: 500,
        })),
      )
      .returning();
    const [tusuk] = await db
      .insert(s.rawMaterials)
      .values({
        name: `${tag} tusuk`,
        category: "PACKAGING",
        purchaseUnit: "pak",
        usageUnit: "pcs",
        conversionFactor: 448,
        usedIn: "OUTLET",
      })
      .returning();
    const requestIds: string[] = [];
    const addRequest = async (
      values: Partial<typeof s.outletRequests.$inferInsert>,
    ) => {
      const [request] = await db
        .insert(s.outletRequests)
        .values({
          branchId: branch.id,
          shiftId: shift.id,
          neededDate: "2026-12-17",
          requestedById: staff.id,
          receivedById: staff.id,
          ...values,
        })
        .returning();
      requestIds.push(request.id);
      return request.id;
    };
    cleanups.push(async () => {
      if (requestIds.length > 0) {
        await db
          .delete(s.outletRequests)
          .where(inArray(s.outletRequests.id, requestIds));
      }
      await db
        .delete(s.stockAllocations)
        .where(eq(s.stockAllocations.branchId, branch.id));
      await db
        .delete(s.restockRequests)
        .where(eq(s.restockRequests.shiftId, shift.id));
      await db.delete(s.shifts).where(eq(s.shifts.id, shift.id));
      await db.delete(s.rawMaterials).where(eq(s.rawMaterials.id, tusuk.id));
      await db.delete(s.products).where(
        inArray(
          s.products.id,
          products.map((product) => product.id),
        ),
      );
      await db.delete(s.branches).where(eq(s.branches.id, branch.id));
      await db.delete(s.businessUnits).where(eq(s.businessUnits.id, unit.id));
    });

    // Jawaban "tidak butuh barang" tidak dikabarkan.
    await addRequest({ status: "NOT_NEEDED" });
    assert.equal(await notif.outletRequestNotification(shift.id), null);

    const pendingId = await addRequest({ status: "PENDING", note: "pagi ya" });
    await db.insert(s.outletRequestItems).values(
      products.map((product) => ({
        requestId: pendingId,
        productId: product.id,
        requestedQty: 20,
      })),
    );
    const request = await notif.outletRequestNotification(shift.id);
    assert.equal(request?.title, `Permintaan barang: ${branch.name}`);
    assert.match(request!.body, /minta untuk Kamis, 17 Des/);
    assert.match(request!.body, /P\d 20, .*\+1 barang lain\. Catatan: pagi ya$/);
    assert.equal(request?.url, "/admin/produksi/permintaan-gerobak");

    const sentId = await addRequest({ status: "SENT" });
    await db.insert(s.outletRequestItems).values({
      requestId: sentId,
      rawMaterialId: tusuk.id,
      requestedQty: 896,
      sentQty: 896,
      receivedQty: 448,
    });
    assert.equal(await notif.deliveryDiscrepancyNotification(sentId), null);
    await db
      .update(s.outletRequests)
      .set({ status: "DISCREPANCY" })
      .where(eq(s.outletRequests.id, sentId));
    assert.match(
      (await notif.deliveryDiscrepancyNotification(sentId))!.body,
      /tusuk dikirim 2 pak diterima 1 pak$/,
    );

    const [allocation] = await db
      .insert(s.stockAllocations)
      .values({
        allocationDate: jakartaDateKey(),
        branchId: branch.id,
        staffId: staff.id,
        receivedById: staff.id,
        status: "DISCREPANCY",
      })
      .returning();
    await db.insert(s.stockAllocationItems).values(
      products.slice(0, 2).map((product, index) => ({
        allocationId: allocation.id,
        productId: product.id,
        productName: product.name,
        unitPrice: 1000,
        unitHpp: 500,
        allocatedQty: 20,
        reportedQty: index === 0 ? 18 : null,
      })),
    );
    const [selisih, ...others] = await notif.openShiftDiscrepancyNotifications(
      allocation.id,
      [],
    );
    assert.equal(others.length, 0);
    assert.match(selisih!.body, /melaporkan .*P1 dikirim 20 diterima 18$/);
    assert.equal(selisih?.url, "/admin/alokasi-stok");

    const [restock] = await db
      .insert(s.restockRequests)
      .values({
        shiftId: shift.id,
        requestedById: staff.id,
        items: [
          {
            productId: products[0].id,
            productName: products[0].name,
            requestedQty: 15,
          },
        ],
      })
      .returning();
    assert.match(
      (await notif.restockRequestNotification(restock.id))!.body,
      /minta sekarang: .*P1 15$/,
    );
  });

  await t.test("isi notifikasi dapur dan pengajuan baru", async () => {
    const [aci] = await db
      .insert(s.rawMaterials)
      .values({
        name: `${tag} aci`,
        category: "MAIN",
        purchaseUnit: "kg",
        usageUnit: "gram",
        conversionFactor: 1000,
        usedIn: "KITCHEN",
      })
      .returning();
    const [kitchen] = await db
      .insert(s.kitchenRequests)
      .values({ requestedById: staff.id })
      .returning();
    const [master] = await db
      .insert(s.masterRequests)
      .values({
        type: "BRANCH",
        payload: { name: "Cabang Baru", businessUnitId: randomUUID() },
        requestedById: staff.id,
      })
      .returning();
    cleanups.push(async () => {
      await db.delete(s.masterRequests).where(eq(s.masterRequests.id, master.id));
      await db
        .delete(s.kitchenRequests)
        .where(eq(s.kitchenRequests.id, kitchen.id));
      await db.delete(s.rawMaterials).where(eq(s.rawMaterials.id, aci.id));
    });
    await db.insert(s.kitchenRequestItems).values({
      requestId: kitchen.id,
      rawMaterialId: aci.id,
      requestedQty: 2500,
    });
    assert.match(
      (await notif.kitchenRequestNotification(kitchen.id))!.body,
      /aci 2\.500 gram \(2,5 kg\)$/,
    );
    const pengajuan = await notif.masterRequestNotification(master.id);
    assert.equal(pengajuan?.title, "Pengajuan cabang baru");
    assert.match(pengajuan!.body, /mengajukan cabang: Cabang Baru$/);
  });

  await t.test(
    "pushToUsers hanya ke user target aktif dengan sesi cocok",
    async () => {
      const [target, other] = await db
        .insert(s.users)
        .values(
          ["target", "lain"].map((suffix) => ({
            name: `${tag} ${suffix}`,
            username: `zz-${randomUUID().slice(0, 8)}`,
            passwordHash: "x",
            role: "STAFF_PENJUALAN" as const,
          })),
        )
        .returning();
      cleanups.push(async () => {
        await db
          .delete(s.users)
          .where(inArray(s.users.id, [target.id, other.id]));
      });

      await push.savePushSubscription(target.id, device("t1"));
      await push.savePushSubscription(other.id, device("x1"));

      async function collect(targetIds: readonly string[]) {
        const sent: string[] = [];
        await push.pushToUsers(targetIds, payload, async (targetDevice) => {
          if (targetDevice.endpoint.includes(tag.slice(3))) {
            sent.push(targetDevice.endpoint.split("-").at(-1)!);
          }
          return "sent";
        });
        return sent.sort();
      }

      // Duplikat ID tidak menggandakan kiriman; user lain tidak ikut.
      assert.deepEqual(await collect([target.id, target.id]), ["t1"]);
      assert.deepEqual(await collect([target.id]), ["t1"]);

      await db
        .update(s.users)
        .set({ isActive: false })
        .where(eq(s.users.id, target.id));
      assert.deepEqual(await collect([target.id]), []);

      await db
        .update(s.users)
        .set({ isActive: true, sessionVersion: 1 })
        .where(eq(s.users.id, target.id));
      assert.deepEqual(await collect([target.id]), []);
    },
  );

  await t.test(
    "notifikasi restock hanya ke anggota shift aktif",
    async () => {
      const [memberA, memberB, former] = await db
        .insert(s.users)
        .values(
          ["A", "B", "C"].map((suffix) => ({
            name: `${tag} Restock ${suffix}`,
            username: `zz-${randomUUID().slice(0, 8)}`,
            passwordHash: "x",
            role: "STAFF_PENJUALAN" as const,
          })),
        )
        .returning();
      const [unit] = await db
        .insert(s.businessUnits)
        .values({ code: `${tag} R`, name: `${tag} Restock` })
        .returning();
      const [branch] = await db
        .insert(s.branches)
        .values({ name: `${tag} Cabang Restock`, businessUnitId: unit.id })
        .returning();
      const [shift] = await db
        .insert(s.shifts)
        .values({ staffId: memberA.id, branchId: branch.id, openingCash: 0 })
        .returning();
      await db.insert(s.shiftMembers).values([
        { shiftId: shift.id, staffId: memberB.id, isActive: true },
        {
          shiftId: shift.id,
          staffId: former.id,
          isActive: false,
          leftAt: new Date(),
        },
      ]);
      const products = await db
        .insert(s.products)
        .values([
          { name: `${tag} Restock P1`, sellPrice: 1000, hpp: 500 },
          { name: `${tag} Restock P2`, sellPrice: 2000, hpp: 1000 },
        ])
        .returning();
      const [allocation] = await db
        .insert(s.stockAllocations)
        .values({
          allocationDate: jakartaDateKey(),
          type: "RESTOCK",
          branchId: branch.id,
          staffId: shift.staffId,
          shiftId: shift.id,
          status: "PENDING",
          note: "pagi ya",
          createdById: admin.id,
        })
        .returning();
      await db.insert(s.stockAllocationItems).values([
        {
          allocationId: allocation.id,
          productId: products[0].id,
          productName: products[0].name,
          unitPrice: 1000,
          unitHpp: 500,
          allocatedQty: 20,
        },
        {
          allocationId: allocation.id,
          productId: products[1].id,
          productName: products[1].name,
          unitPrice: 2000,
          unitHpp: 1000,
          allocatedQty: 5,
        },
      ]);
      cleanups.push(async () => {
        await db
          .delete(s.stockAllocations)
          .where(eq(s.stockAllocations.branchId, branch.id));
        await db.delete(s.shifts).where(eq(s.shifts.id, shift.id));
        await db
          .delete(s.products)
          .where(
            inArray(
              s.products.id,
              products.map((product) => product.id),
            ),
          );
        await db.delete(s.branches).where(eq(s.branches.id, branch.id));
        await db
          .delete(s.businessUnits)
          .where(eq(s.businessUnits.id, unit.id));
        await db
          .delete(s.users)
          .where(inArray(s.users.id, [memberA.id, memberB.id, former.id]));
      });

      const notification = await staffNotif.restockSentNotification(
        allocation.id,
        admin.id,
      );
      assert.ok(notification);
      assert.deepEqual(
        [...notification.userIds].sort(),
        [memberA.id, memberB.id].sort(),
      );
      assert.equal(notification.title, `Restock dikirim: ${branch.name}`);
      assert.ok(
        notification.body.startsWith(`${admin.name} mengirim `),
        notification.body,
      );
      assert.ok(
        notification.body.includes(`${products[0].name} 20`),
        notification.body,
      );
      assert.ok(
        notification.body.includes(`${products[1].name} 5`),
        notification.body,
      );
      assert.ok(notification.body.endsWith(". Catatan: pagi ya"));
      assert.equal(notification.url, "/shift/pos");
      assert.equal(notification.tag, `restock-sent-${allocation.id}`);

      const withoutActor = await staffNotif.restockSentNotification(
        allocation.id,
        memberA.id,
      );
      assert.deepEqual(withoutActor?.userIds, [memberB.id]);

      await db
        .update(s.stockAllocations)
        .set({ status: "RECEIVED" })
        .where(eq(s.stockAllocations.id, allocation.id));
      assert.equal(
        await staffNotif.restockSentNotification(allocation.id, admin.id),
        null,
      );

      await db
        .update(s.stockAllocations)
        .set({ status: "PENDING", type: "INITIAL" })
        .where(eq(s.stockAllocations.id, allocation.id));
      assert.equal(
        await staffNotif.restockSentNotification(allocation.id, admin.id),
        null,
      );
    },
  );
});
