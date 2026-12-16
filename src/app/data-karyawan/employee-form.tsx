"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { CheckCircle2, CircleAlert, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { apiRequest } from "@/lib/client-api";
import {
  BANK_OPTIONS,
  EMERGENCY_RELATIONS,
  GENDERS,
  MARITAL_STATUSES,
  employeeSubmitSchema,
} from "@/lib/employees";
import { PhotoField } from "./photo-field";

const EMPTY = {
  fullName: "",
  nik: "",
  address: "",
  birthDate: "",
  gender: "",
  maritalStatus: "",
  joinedOn: "",
  phone: "",
  email: "",
  emergencyName: "",
  emergencyRelation: "",
  emergencyPhone: "",
  bankName: "",
  bankAccountNumber: "",
  hasAccount: "",
};

type Values = typeof EMPTY;
type FieldErrors = Record<string, string>;

const OTHER_BANK = "__other__";

export function EmployeeForm({ today }: { today: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>(EMPTY);
  const [bankChoice, setBankChoice] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);

  function change(name: keyof Values, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    clearError(name);
  }

  function clearError(name: string) {
    setErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  function showErrors(fields: FieldErrors, message: string) {
    setErrors(fields);
    setError(message);
    // Form ini panjang di HP: bawa layar ke isian pertama yang salah.
    const first = [
      ...(formRef.current?.querySelectorAll<HTMLElement>("[data-field]") ?? []),
    ].find((element) => fields[element.dataset.field ?? ""]);
    first?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    setError(null);

    const parsed = employeeSubmitSchema.safeParse(values);
    const fields: FieldErrors = {};
    for (const issue of parsed.error?.issues ?? []) {
      fields[String(issue.path[0])] ??= issue.message;
    }
    if (!photo) fields.photo = "Foto diri wajib diisi";
    if (!photo || !parsed.success) {
      showErrors(fields, "Masih ada isian yang kosong atau salah.");
      return;
    }

    const body = new FormData();
    for (const [name, value] of Object.entries(values)) body.append(name, value);
    body.append("photo", photo, photo.name);

    setSending(true);
    const result = await apiRequest("/api/employees", { method: "POST", body });
    setSending(false);
    if (!result.ok) {
      showErrors(result.fields ?? {}, result.error);
      return;
    }
    setDone(true);
    window.scrollTo({ top: 0 });
  }

  if (done) {
    return (
      <section className="card mt-5 p-6 text-center" role="status">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-leaf-soft text-leaf">
          <CheckCircle2 className="size-7" />
        </span>
        <h2 className="mt-4 font-display text-2xl font-extrabold text-ink">
          Data sudah terkirim
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Terima kasih, {values.fullName.trim()}. Kamu tidak perlu mengisi lagi.
          Kalau ada yang salah, hubungi owner.
        </p>
      </section>
    );
  }

  const text = (name: keyof Values) => ({
    id: `emp-${name}`,
    name,
    value: values[name],
    "aria-invalid": Boolean(errors[name]),
    onChange: (event: { target: { value: string } }) =>
      change(name, event.target.value),
  });

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      className="mt-5 space-y-4"
    >
      <Section title="Data diri">
        <Item name="fullName" label="Nama lengkap sesuai KTP" errors={errors}>
          <Input {...text("fullName")} autoComplete="name" maxLength={100} />
        </Item>
        <Item
          name="nik"
          label="NIK KTP"
          hint={`${values.nik.replace(/\D/g, "").length} dari 16 angka`}
          errors={errors}
        >
          <Input
            {...text("nik")}
            inputMode="numeric"
            autoComplete="off"
            maxLength={22}
          />
        </Item>
        <Item name="birthDate" label="Tanggal lahir" errors={errors}>
          <Input
            {...text("birthDate")}
            type="date"
            min="1930-01-01"
            max={today}
            autoComplete="bday"
          />
        </Item>
        <Choices
          name="gender"
          label="Jenis kelamin"
          options={GENDERS}
          value={values.gender}
          onChange={(value) => change("gender", value)}
          errors={errors}
        />
        <Choices
          name="maritalStatus"
          label="Status menikah"
          options={MARITAL_STATUSES}
          value={values.maritalStatus}
          onChange={(value) => change("maritalStatus", value)}
          errors={errors}
        />
        <Item
          name="address"
          label="Alamat rumah"
          hint="Alamat tempat tinggal sekarang, lengkap dengan RT/RW dan kecamatan."
          errors={errors}
        >
          <Textarea
            {...text("address")}
            autoComplete="street-address"
            maxLength={300}
            rows={3}
          />
        </Item>
        <PhotoField
          value={photo}
          onChange={(file) => {
            setPhoto(file);
            clearError("photo");
          }}
          error={errors.photo}
        />
      </Section>

      <Section title="Kontak dan pekerjaan">
        <Item name="phone" label="Nomor HP" errors={errors}>
          <Input
            {...text("phone")}
            type="tel"
            autoComplete="tel"
            placeholder="0812xxxxxxxx"
            maxLength={20}
          />
        </Item>
        <Item name="email" label="Email" errors={errors}>
          <Input
            {...text("email")}
            type="email"
            autoComplete="email"
            placeholder="nama@email.com"
            maxLength={120}
          />
        </Item>
        <Item
          name="joinedOn"
          label="Tanggal bergabung dengan CIBOM"
          hint="Kalau lupa tanggal pastinya, isi perkiraan."
          errors={errors}
        >
          <Input
            {...text("joinedOn")}
            type="date"
            min="2000-01-01"
            max={today}
          />
        </Item>
        <Choices
          name="hasAccount"
          label="Apakah kamu sudah terdaftar sebagai karyawan di aplikasi CIBOM?"
          hint="Kalau ya, isi nomor HP dan email yang sama dengan akun kamu."
          options={{ yes: "Ya", no: "Tidak" }}
          value={values.hasAccount}
          onChange={(value) => change("hasAccount", value)}
          errors={errors}
        />
      </Section>

      <Section title="Kontak darurat">
        <Item name="emergencyName" label="Nama" errors={errors}>
          <Input {...text("emergencyName")} autoComplete="off" maxLength={100} />
        </Item>
        <Choices
          name="emergencyRelation"
          label="Hubungan dengan kamu"
          options={EMERGENCY_RELATIONS}
          value={values.emergencyRelation}
          onChange={(value) => change("emergencyRelation", value)}
          errors={errors}
        />
        <Item name="emergencyPhone" label="Nomor HP" errors={errors}>
          <Input
            {...text("emergencyPhone")}
            type="tel"
            autoComplete="off"
            placeholder="0812xxxxxxxx"
            maxLength={20}
          />
        </Item>
      </Section>

      <Section title="Rekening">
        <Item name="bankName" label="Bank" errors={errors}>
          <Select
            id="emp-bankName"
            value={bankChoice}
            aria-invalid={Boolean(errors.bankName)}
            onChange={(event) => {
              const choice = event.target.value;
              setBankChoice(choice);
              change("bankName", choice === OTHER_BANK ? "" : choice);
            }}
          >
            <option value="">Pilih bank</option>
            {BANK_OPTIONS.map((bank) => (
              <option key={bank} value={bank}>
                {bank}
              </option>
            ))}
            <option value={OTHER_BANK}>Lainnya</option>
          </Select>
          {bankChoice === OTHER_BANK ? (
            <Input
              className="mt-2"
              value={values.bankName}
              onChange={(event) => change("bankName", event.target.value)}
              aria-label="Nama bank lainnya"
              placeholder="Tulis nama bank"
              maxLength={40}
            />
          ) : null}
        </Item>
        <Item name="bankAccountNumber" label="Nomor rekening" errors={errors}>
          <Input
            {...text("bankAccountNumber")}
            inputMode="numeric"
            autoComplete="off"
            maxLength={26}
          />
        </Item>
      </Section>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-berry/15 bg-berry-soft px-3.5 py-3 text-sm leading-relaxed text-berry"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <Button type="submit" size="lg" className="w-full" loading={sending}>
        {sending ? "Mengirim data..." : "Kirim data"}
        {sending ? null : <Send className="size-4" />}
      </Button>
      <p className="pb-6 text-center text-xs leading-relaxed text-muted-foreground">
        Dengan mengirim, kamu setuju data ini disimpan owner CIBOM untuk
        keperluan kepegawaian.
      </p>
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
      {children}
    </section>
  );
}

function Item({
  name,
  label,
  hint,
  errors,
  children,
}: {
  name: string;
  label: string;
  hint?: string;
  errors: FieldErrors;
  children: ReactNode;
}) {
  return (
    <div data-field={name}>
      <Field
        label={label}
        htmlFor={`emp-${name}`}
        hint={hint}
        error={errors[name]}
        required
      >
        {children}
      </Field>
    </div>
  );
}

/** Pilihan yang cukup diketuk, tanpa membuka daftar. */
function Choices({
  name,
  label,
  hint,
  options,
  value,
  onChange,
  errors,
}: {
  name: string;
  label: string;
  hint?: string;
  options: Record<string, string>;
  value: string;
  onChange: (value: string) => void;
  errors: FieldErrors;
}) {
  return (
    <fieldset data-field={name}>
      <legend className="field-label">
        {label}
        <span className="ml-0.5 text-brand">*</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {Object.entries(options).map(([key, optionLabel]) => (
          <label
            key={key}
            className="relative flex min-h-11 cursor-pointer items-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink transition has-checked:border-brand has-checked:bg-brand-soft has-checked:text-brand-dark has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand"
          >
            <input
              type="radio"
              name={name}
              value={key}
              checked={value === key}
              onChange={() => onChange(key)}
              className="sr-only"
            />
            {optionLabel}
          </label>
        ))}
      </div>
      {errors[name] ? (
        <p className="field-error">{errors[name]}</p>
      ) : hint ? (
        <p className="field-hint">{hint}</p>
      ) : null}
    </fieldset>
  );
}
