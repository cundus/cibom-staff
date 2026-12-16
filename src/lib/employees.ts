import { z } from "zod";
import { jakartaDateKey } from "@/lib/format";
import { normalizeEmail, normalizePhone } from "@/lib/normalize";

/** Alamat form data karyawan yang dibagikan owner (tanpa login). */
export const EMPLOYEE_FORM_PATH = "/data-karyawan";

export const MARITAL_STATUSES = {
  SINGLE: "Belum menikah",
  MARRIED: "Menikah",
  DIVORCED: "Cerai",
} as const;

export const GENDERS = {
  FEMALE: "Perempuan",
  MALE: "Laki-laki",
} as const;

export const EMERGENCY_RELATIONS = {
  PARENT: "Orang tua",
  WIFE: "Istri",
  HUSBAND: "Suami",
  SIBLING: "Saudara",
  OTHER: "Lainnya",
} as const;

export type MaritalStatus = keyof typeof MARITAL_STATUSES;
export type Gender = keyof typeof GENDERS;
export type EmergencyRelation = keyof typeof EMERGENCY_RELATIONS;

const keysOf = <K extends string>(record: Record<K, string>) =>
  Object.keys(record) as [K, ...K[]];

/** Pilihan bank di form; "Lainnya" membuka isian bebas. */
export const BANK_OPTIONS = [
  "BCA",
  "BRI",
  "BNI",
  "Mandiri",
  "BSI",
  "Bank BJB",
  "BTN",
  "CIMB Niaga",
  "Permata",
  "Danamon",
  "SeaBank",
  "Bank Jago",
] as const;

const phoneField = (label: string) =>
  z
    .string(`${label} wajib diisi`)
    .trim()
    .min(1, `${label} wajib diisi`)
    .max(20, `${label} maksimal 20 karakter`)
    .refine(
      (value) => normalizePhone(value) !== null,
      "Gunakan nomor HP yang valid, mis. 081234567890.",
    )
    .transform((value) => normalizePhone(value) ?? value);

const textField = (label: string, min: number, max: number) =>
  z
    .string(`${label} wajib diisi`)
    .trim()
    .min(1, `${label} wajib diisi`)
    .min(min, `${label} minimal ${min} karakter`)
    .max(max, `${label} maksimal ${max} karakter`);

const pastDate = (label: string, earliest: string) =>
  z
    .string(`${label} wajib diisi`)
    .trim()
    .min(1, `${label} wajib diisi`)
    .refine(
      (value) => z.iso.date().safeParse(value).success,
      `${label} tidak valid`,
    )
    .refine(
      (value) => value >= earliest && value <= jakartaDateKey(),
      `${label} tidak masuk akal, periksa tahunnya`,
    );

/** Angka saja; spasi, titik, dan strip yang diketik orang dibuang. */
const digits = (value: unknown) =>
  typeof value === "string" ? value.replace(/[\s.-]/g, "") : value;

export const employeeSubmitSchema = z
  .object({
    fullName: textField("Nama lengkap", 2, 100),
    nik: z.preprocess(
      digits,
      z.string("NIK wajib diisi").regex(/^\d{16}$/, "NIK harus 16 angka"),
    ),
    address: textField("Alamat rumah", 10, 300),
    birthDate: pastDate("Tanggal lahir", "1930-01-01"),
    gender: z.enum(keysOf(GENDERS), "Pilih jenis kelamin"),
    maritalStatus: z.enum(keysOf(MARITAL_STATUSES), "Pilih status menikah"),
    joinedOn: pastDate("Tanggal bergabung", "2000-01-01"),
    phone: phoneField("Nomor HP"),
    email: z
      .string("Email wajib diisi")
      .trim()
      .min(1, "Email wajib diisi")
      .max(120, "Email maksimal 120 karakter")
      .refine(
        (value) => z.email().safeParse(value).success,
        "Format email tidak valid",
      )
      .transform(normalizeEmail),
    emergencyName: textField("Nama kontak darurat", 2, 100),
    emergencyRelation: z.enum(
      keysOf(EMERGENCY_RELATIONS),
      "Pilih hubungan kontak darurat",
    ),
    emergencyPhone: phoneField("Nomor HP kontak darurat"),
    bankName: textField("Nama bank", 2, 40),
    bankAccountNumber: z.preprocess(
      digits,
      z
        .string("Nomor rekening wajib diisi")
        .regex(/^\d{6,20}$/, "Nomor rekening berisi 6–20 angka"),
    ),
    hasAccount: z
      .enum(["yes", "no"], "Pilih ya atau tidak")
      .transform((value) => value === "yes"),
  })
  .refine((data) => data.joinedOn > data.birthDate, {
    message: "Tanggal bergabung harus setelah tanggal lahir",
    path: ["joinedOn"],
  })
  .refine((data) => data.emergencyPhone !== data.phone, {
    message: "Isi nomor orang lain, bukan nomor kamu sendiri",
    path: ["emergencyPhone"],
  });

export type EmployeeSubmitInput = z.output<typeof employeeSubmitSchema>;

export const employeeLinkSchema = z.object({
  userId: z.uuid("Akun tidak valid").nullable(),
});

type Identity = { name: string; email: string | null; phone: string | null };

export type AccountMatchField = "phone" | "email" | "name";

export const ACCOUNT_MATCH_LABELS: Record<AccountMatchField, string> = {
  phone: "nomor HP sama",
  email: "email sama",
  name: "nama sama",
};

/** "Mis.Andini" dan "mis  andini" dianggap nama yang sama. */
function comparableName(value: string) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Hal yang sama antara data karyawan dan sebuah akun. */
export function accountMatchFields(
  person: Identity,
  account: Identity,
): AccountMatchField[] {
  const fields: AccountMatchField[] = [];
  const phone = person.phone ? normalizePhone(person.phone) : null;
  if (phone && account.phone && normalizePhone(account.phone) === phone) {
    fields.push("phone");
  }
  if (
    person.email &&
    account.email &&
    normalizeEmail(account.email) === normalizeEmail(person.email)
  ) {
    fields.push("email");
  }
  const name = comparableName(person.name);
  if (name && comparableName(account.name) === name) fields.push("name");
  return fields;
}

/** Nomor HP, email, dan nama semuanya sama: aman ditautkan otomatis. */
export function isFullAccountMatch(fields: readonly AccountMatchField[]) {
  return fields.length === 3;
}
