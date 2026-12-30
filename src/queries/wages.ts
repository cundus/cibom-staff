import { sql } from "drizzle-orm";
import { db, type DbExecutor } from "@/db";
import { jakartaDateKey } from "@/lib/format";
import { monthRange } from "@/lib/period";

/** Tarif harian yang berlaku untuk `wp.id` pada tanggal tertentu. */
const rateOn = (dateSql: ReturnType<typeof sql>) => sql`(
  select r.daily_amount from wage_rates r
  where r.person_id = wp.id and r.start_date <= ${dateSql}
  order by r.start_date desc limit 1
)`;

export type ShiftWage = {
  /** Kunci kirim: `personId` bila sudah ada, kalau belum `staffId`. */
  personId: string | null;
  staffId: string | null;
  name: string;
  /** `null` berarti owner belum mengatur tarifnya. */
  rate: number | null;
  status: "NONE" | "TAKEN" | "SKIPPED";
  amount: number | null;
  /** Nama cabang bila ditandai di shift lain pada hari yang sama. */
  otherBranch: string | null;
};

/**
 * Uang harian orang-orang di shift ini pada hari kerjanya. Yang training atau
 * bertarif 0, atau dikeluarkan dari daftar tidak ditanya; orang tambahan muncul setelah uangnya tercatat.
 */
export async function getShiftWages(
  shiftId: string,
  executor: DbExecutor = db,
): Promise<ShiftWage[]> {
  const result = await executor.execute<{
    person_id: string | null;
    staff_id: string | null;
    name: string;
    rate: number | null;
    amount: number | null;
    expense_branch: string | null;
    skipped: boolean;
    skip_branch: string | null;
  }>(sql`
    with s as (
      select id, to_char(opened_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD') as day
      from shifts where id = ${shiftId}
    ), people as (
      select wp.id as person_id, m.staff_id, u.name, m.joined_at as sort_at, true as member
      from shift_members m
      join s on s.id = m.shift_id
      join users u on u.id = m.staff_id
      left join wage_people wp on wp.user_id = m.staff_id
      where not m.is_training and coalesce(wp.is_active, true)
      union all
      select wp.id, wp.user_id, coalesce(u.name, wp.name), e.created_at, false
      from shift_expenses e
      join s on s.id = e.shift_id
      join wage_people wp on wp.id = e.wage_person_id
      left join users u on u.id = wp.user_id
      where e.status in ('PENDING', 'APPROVED')
        and not exists (
          select 1 from shift_members m
          where m.shift_id = s.id and m.staff_id = wp.user_id
            and not m.is_training and wp.is_active
        )
    )
    select p.person_id, p.staff_id, p.name,
      (select ${rateOn(sql`s.day`)} from wage_people wp where wp.id = p.person_id) as rate,
      e.amount,
      case when e.shift_id <> s.id then eb.name end as expense_branch,
      k.person_id is not null as skipped,
      case when k.shift_id <> s.id then kb.name end as skip_branch
    from people p
    cross join s
    left join shift_expenses e on e.wage_person_id = p.person_id
      and e.wage_date = s.day and e.status in ('PENDING', 'APPROVED')
    left join shifts es on es.id = e.shift_id
    left join branches eb on eb.id = es.branch_id
    left join wage_skips k on k.person_id = p.person_id and k.work_date = s.day
    left join shifts ks on ks.id = k.shift_id
    left join branches kb on kb.id = ks.branch_id
    order by p.member desc, p.sort_at, p.name
  `);
  return result.rows
    .filter((row) => row.rate !== 0 || row.amount !== null)
    .map((row) => ({
      personId: row.person_id,
      staffId: row.staff_id,
      name: row.name,
      rate: row.rate,
      status:
        row.amount !== null ? "TAKEN" : row.skipped ? "SKIPPED" : "NONE",
      amount: row.amount,
      otherBranch: row.amount !== null ? row.expense_branch : row.skip_branch,
    }));
}

export type ExtraWagePerson = {
  personId: string | null;
  staffId: string | null;
  name: string;
};

/** Orang di luar shift yang juga bisa dibayar. Tarifnya sengaja tidak dikirim. */
export async function listExtraWagePeople(
  shiftId: string,
): Promise<ExtraWagePerson[]> {
  const result = await db.execute<{
    person_id: string | null;
    staff_id: string | null;
    name: string;
  }>(sql`
    with everyone as (
      select wp.id as person_id, u.id as staff_id, u.name
      from users u left join wage_people wp on wp.user_id = u.id
      where u.is_active and coalesce(wp.is_active, u.role::text like 'STAFF_%')
      union all
      select wp.id, null, wp.name from wage_people wp
      where wp.user_id is null and wp.is_active
    )
    select e.* from everyone e
    where not exists (
      select 1 from shift_members m
      where m.shift_id = ${shiftId} and m.staff_id = e.staff_id and not m.is_training
    ) and not exists (
      select 1 from shift_expenses x
      where x.shift_id = ${shiftId} and x.wage_person_id = e.person_id
        and x.status in ('PENDING', 'APPROVED')
    )
    order by lower(e.name)
  `);
  return result.rows.map((row) => ({
    personId: row.person_id,
    staffId: row.staff_id,
    name: row.name,
  }));
}

export type WagePersonRow = {
  personId: string | null;
  staffId: string | null;
  name: string;
  username: string | null;
  isActive: boolean;
  /** Tarif yang berlaku hari ini; `null` bila belum diatur atau belum mulai. */
  current: { daily: number; monthly: number; startDate: string } | null;
  /** Semua tarif, terbaru dulu. */
  rates: { daily: number; monthly: number; startDate: string }[];
};

/** Semua akun staff aktif ditambah nama yang pernah diatur. Khusus owner. */
export async function listWagePeople(): Promise<WagePersonRow[]> {
  const today = jakartaDateKey();
  const result = await db.execute<{
    person_id: string | null;
    staff_id: string | null;
    name: string;
    username: string | null;
    is_active: boolean;
    rates: WagePersonRow["rates"];
  }>(sql`
    select wp.id as person_id, u.id as staff_id, coalesce(u.name, wp.name) as name,
      u.username, coalesce(wp.is_active, true) and coalesce(u.is_active, true) as is_active,
      coalesce((
        select json_agg(json_build_object(
          'daily', r.daily_amount, 'monthly', r.monthly_amount, 'startDate', r.start_date
        ) order by r.start_date desc)
        from wage_rates r where r.person_id = wp.id
      ), '[]'::json) as rates
    from wage_people wp
    full join users u on u.id = wp.user_id
    where wp.id is not null or (u.is_active and u.role::text like 'STAFF_%')
    order by 5 desc, lower(coalesce(u.name, wp.name))
  `);
  return result.rows.map((row) => ({
    personId: row.person_id,
    staffId: row.staff_id,
    name: row.name,
    username: row.username,
    isActive: row.is_active,
    current: row.rates.find((rate) => rate.startDate <= today) ?? null,
    rates: row.rates,
  }));
}

export type WageReportRow = {
  personId: string;
  name: string;
  workDays: number;
  takenDays: number;
  takenTotal: number;
  /** Hari kerja yang uang hariannya belum ditandai sama sekali. */
  missingDates: string[];
};

/**
 * Uang harian per orang dalam sebulan. Hari kerja baru dihitung sejak tarif
 * pertamanya berlaku, karena catatan sebelumnya belum memakai nama.
 */
export async function getWageReport(monthKey: string): Promise<WageReportRow[]> {
  const { from, to } = monthRange(monthKey);
  const result = await db.execute<{
    person_id: string;
    name: string;
    work_days: number;
    taken_days: number;
    taken_total: number;
    missing_dates: string[];
  }>(sql`
    with worked as (
      select distinct wp.id as person_id,
        to_char(s.opened_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD') as day,
        bool_or(s.status = 'OPEN') over (
          partition by wp.id, to_char(s.opened_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD')
        ) as running
      from shift_members m
      join shifts s on s.id = m.shift_id and s.status <> 'CANCELLED'
      join wage_people wp on wp.user_id = m.staff_id
      where not m.is_training
        and s.opened_at >= ${`${from}T00:00:00+07:00`}::timestamptz
        and s.opened_at < ${`${to}T00:00:00+07:00`}::timestamptz + interval '1 day'
    ), counted as (
      select w.* from worked w
      where w.day >= (select min(r.start_date) from wage_rates r where r.person_id = w.person_id)
    ), taken as (
      select wage_person_id as person_id, wage_date as day, amount from shift_expenses
      where wage_person_id is not null and status in ('PENDING', 'APPROVED')
        and wage_date between ${from} and ${to}
    )
    select wp.id as person_id, coalesce(u.name, wp.name) as name,
      (select count(*)::int from counted c where c.person_id = wp.id) as work_days,
      (select count(*)::int from taken t where t.person_id = wp.id) as taken_days,
      (select coalesce(sum(t.amount), 0)::int from taken t where t.person_id = wp.id) as taken_total,
      coalesce((
        select json_agg(c.day order by c.day) from counted c
        where c.person_id = wp.id and not c.running
          and coalesce(${rateOn(sql`c.day`)}, 0) > 0
          and not exists (select 1 from taken t where t.person_id = c.person_id and t.day = c.day)
          and not exists (select 1 from wage_skips k where k.person_id = c.person_id and k.work_date = c.day)
      ), '[]'::json) as missing_dates
    from wage_people wp left join users u on u.id = wp.user_id
    where exists (select 1 from counted c where c.person_id = wp.id)
      or exists (select 1 from taken t where t.person_id = wp.id)
    order by lower(coalesce(u.name, wp.name))
  `);
  return result.rows.map((row) => ({
    personId: row.person_id,
    name: row.name,
    workDays: row.work_days,
    takenDays: row.taken_days,
    takenTotal: row.taken_total,
    missingDates: row.missing_dates,
  }));
}
