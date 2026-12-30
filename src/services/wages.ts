import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import type { z } from "zod";
import { db, type DbExecutor } from "@/db";
import {
  branches,
  expenseCategories,
  shiftExpenses,
  shifts,
  users,
  wagePeople,
  wageRates,
  wageSkips,
} from "@/db/schema";
import { formatRupiah, jakartaDateKey } from "@/lib/format";
import {
  maxWageAmount,
  WAGE_CATEGORY_NAME,
  type shiftWageSchema,
  type wagePersonSchema,
} from "@/lib/wages";
import { lockOpenShift } from "@/queries/shifts";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { isUniqueViolation, ServiceError } from "./errors";

type ShiftWageInput = z.infer<typeof shiftWageSchema>;
type WagePersonInput = z.infer<typeof wagePersonSchema>;

/** Ambil orang untuk akun ini; dibuat bila owner belum pernah mengaturnya. */
async function personForStaff(tx: DbExecutor, staffId: string) {
  const [user] = await tx
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, staffId))
    .limit(1);
  if (!user) throw new ServiceError("Akun staff tidak ditemukan.", 404);
  await tx
    .insert(wagePeople)
    .values({ userId: staffId, name: user.name })
    .onConflictDoNothing({ target: wagePeople.userId });
  const [person] = await tx
    .select()
    .from(wagePeople)
    .where(eq(wagePeople.userId, staffId))
    .limit(1);
  return { ...person, name: user.name };
}

async function findPerson(
  tx: DbExecutor,
  input: { personId?: string; staffId?: string },
) {
  if (input.staffId) return personForStaff(tx, input.staffId);
  const [person] = await tx
    .select({
      id: wagePeople.id,
      userId: wagePeople.userId,
      name: sql<string>`coalesce(${users.name}, ${wagePeople.name})`,
      isActive: wagePeople.isActive,
    })
    .from(wagePeople)
    .leftJoin(users, eq(users.id, wagePeople.userId))
    .where(eq(wagePeople.id, input.personId!))
    .limit(1);
  if (!person) throw new ServiceError("Nama tidak ditemukan.", 404);
  return person;
}

/** Tarif yang berlaku pada `day`, atau `null` bila belum diatur. */
async function rateAt(tx: DbExecutor, personId: string, day: string) {
  const [rate] = await tx
    .select()
    .from(wageRates)
    .where(and(eq(wageRates.personId, personId), lte(wageRates.startDate, day)))
    .orderBy(desc(wageRates.startDate))
    .limit(1);
  return rate ?? null;
}

async function wageCategoryId(tx: DbExecutor) {
  const read = () =>
    tx
      .select({ id: expenseCategories.id })
      .from(expenseCategories)
      .where(
        eq(sql`lower(${expenseCategories.name})`, WAGE_CATEGORY_NAME.toLowerCase()),
      )
      .limit(1);
  const [existing] = await read();
  if (existing) return existing.id;
  await tx
    .insert(expenseCategories)
    .values({ name: WAGE_CATEGORY_NAME })
    .onConflictDoNothing();
  const [created] = await read();
  return created.id;
}

/**
 * Tandai uang harian satu orang untuk hari kerja shift ini. Yang diambil
 * menjadi pengeluaran shift biasa (menunggu persetujuan admin), jadi memotong
 * laci dan masuk laba rugi lewat satu pintu yang sama.
 */
export async function recordShiftWage(
  shiftId: string,
  staffId: string,
  input: ShiftWageInput,
) {
  try {
    return await db.transaction(async (tx) => {
      const shift = await lockOpenShift(tx, shiftId, staffId);
      if (!shift) {
        throw new ServiceError("Shift tidak ditemukan atau sudah ditutup.", 409);
      }
      const [{ openedAt }] = await tx
        .select({ openedAt: shifts.openedAt })
        .from(shifts)
        .where(eq(shifts.id, shiftId));
      const day = jakartaDateKey(openedAt);
      const person = await findPerson(tx, input);
      if (!person.isActive) {
        throw new ServiceError(`${person.name} sudah tidak aktif di daftar.`, 409);
      }

      const [taken] = await tx
        .select({
          shiftId: shiftExpenses.shiftId,
          amount: shiftExpenses.amount,
          branchName: branches.name,
        })
        .from(shiftExpenses)
        .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
        .innerJoin(branches, eq(branches.id, shifts.branchId))
        .where(
          and(
            eq(shiftExpenses.wagePersonId, person.id),
            eq(shiftExpenses.wageDate, day),
            inArray(shiftExpenses.status, ["PENDING", "APPROVED"]),
          ),
        )
        .limit(1);
      if (taken) {
        // Ketukan ganda atau kirim ulang setelah sinyal putus: sudah beres.
        if (
          input.taken &&
          taken.shiftId === shiftId &&
          (input.amount === undefined || input.amount === taken.amount)
        ) {
          return { status: "TAKEN" as const, amount: taken.amount };
        }
        throw new ServiceError(
          `Uang harian ${person.name} hari ini sudah tercatat ${formatRupiah(taken.amount)} di ${taken.branchName}. Kalau salah, batalkan dulu yang itu.`,
          409,
        );
      }

      if (!input.taken) {
        await tx
          .insert(wageSkips)
          .values({ personId: person.id, workDate: day, shiftId, createdById: staffId })
          .onConflictDoUpdate({
            target: [wageSkips.personId, wageSkips.workDate],
            set: { shiftId, createdById: staffId, createdAt: new Date() },
          });
        return { status: "SKIPPED" as const, amount: null };
      }

      const rate = (await rateAt(tx, person.id, day))?.dailyAmount || null;
      const amount = input.amount ?? rate;
      if (!amount) {
        throw new ServiceError(
          `Tarif ${person.name} belum diatur owner. Isi nominal dan alasannya.`,
          400,
          { amount: "Isi nominalnya" },
        );
      }
      const max = maxWageAmount(rate);
      if (amount > max) {
        throw new ServiceError(
          `${formatRupiah(amount)} terlalu besar untuk uang harian${rate ? ` (biasanya ${formatRupiah(rate)})` : ""}. Cek lagi angka nolnya. Bonus dicatat terpisah.`,
          400,
          { amount: `Paling besar ${formatRupiah(max)}` },
        );
      }
      const differs = amount !== rate;
      const reason = input.reason?.trim() ?? "";
      if (differs && reason.length < 5) {
        throw new ServiceError(
          rate
            ? `Tulis alasannya, karena biasanya ${formatRupiah(rate)}.`
            : "Tulis alasannya, karena tarifnya belum diatur owner.",
          400,
          { reason: "Tulis alasan minimal 5 huruf" },
        );
      }

      await tx
        .delete(wageSkips)
        .where(and(eq(wageSkips.personId, person.id), eq(wageSkips.workDate, day)));
      await tx.insert(shiftExpenses).values({
        shiftId,
        createdById: staffId,
        categoryId: await wageCategoryId(tx),
        description: `Uang harian ${person.name}${
          differs
            ? rate
              ? ` (biasanya ${formatRupiah(rate)})`
              : " (tarif belum diatur)"
            : ""
        }`,
        amount,
        isAboveLimit: rate !== null && amount > rate,
        limitReason: differs ? reason : null,
        wagePersonId: person.id,
        wageDate: day,
        wageRate: rate,
      });
      return { status: "TAKEN" as const, amount };
    });
  } catch (error) {
    // Dua cabang menandai orang yang sama bersamaan.
    if (isUniqueViolation(error, "shift_expenses_wage_once_per_day")) {
      throw new ServiceError(
        "Uang harian orang ini baru saja tercatat di shift lain. Muat ulang halaman.",
        409,
      );
    }
    throw error;
  }
}

/** Simpan tarif seseorang. Nominal sengaja tidak ditulis di audit log. */
export async function saveWagePerson(input: WagePersonInput, actorId: string) {
  try {
    return await db.transaction(async (tx) => {
      let personId: string;
      if (input.personId || input.staffId) {
        const person = await findPerson(tx, input);
        personId = person.id;
        await tx
          .update(wagePeople)
          .set({
            isActive: input.isActive,
            ...(person.userId === null && input.name ? { name: input.name } : {}),
          })
          .where(eq(wagePeople.id, personId));
      } else {
        const [created] = await tx
          .insert(wagePeople)
          .values({ name: input.name!, isActive: input.isActive })
          .returning({ id: wagePeople.id });
        personId = created.id;
      }

      const current = await rateAt(tx, personId, input.startDate);
      // Dikeluarkan sebelum pernah diberi tarif: jangan simpan tarif Rp0.
      const changed =
        (!current &&
          (input.isActive || input.dailyAmount > 0 || input.monthlyAmount > 0)) ||
        (current !== null &&
          (current.dailyAmount !== input.dailyAmount ||
            current.monthlyAmount !== input.monthlyAmount));
      if (changed) {
        const values = {
          dailyAmount: input.dailyAmount,
          monthlyAmount: input.monthlyAmount,
          createdById: actorId,
        };
        await tx
          .insert(wageRates)
          .values({ personId, startDate: input.startDate, ...values })
          .onConflictDoUpdate({
            target: [wageRates.personId, wageRates.startDate],
            set: { ...values, createdAt: new Date() },
          });
      }

      await recordAudit(
        {
          actorId,
          action: AUDIT_ACTIONS.WAGE_PERSON_SAVE,
          entityType: AUDIT_ENTITY_TYPES.WAGE_PERSON,
          entityId: personId,
          reason: changed
            ? `Tarif diubah, berlaku mulai ${input.startDate}`
            : "Data uang harian diubah",
          before: {},
          after: { isActive: input.isActive, startDate: input.startDate },
        },
        tx,
      );
      return { personId };
    });
  } catch (error) {
    if (isUniqueViolation(error, "wage_people_name_unique")) {
      throw new ServiceError("Nama ini sudah ada di daftar.", 409, {
        name: "Nama sudah dipakai",
      });
    }
    throw error;
  }
}
