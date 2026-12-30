import type { Metadata } from "next";
import { requireOwner } from "@/lib/auth";
import type { RawSearchParams } from "@/lib/data-table";
import { jakartaDateKey } from "@/lib/format";
import { getWageReport, listWagePeople } from "@/queries/wages";
import { WageManager } from "./wage-manager";

export const metadata: Metadata = {
  title: "Uang harian & gaji",
};

export default async function WagesPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requireOwner();
  const today = jakartaDateKey();
  const { bulan } = await searchParams;
  const month =
    typeof bulan === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(bulan)
      ? bulan
      : today.slice(0, 7);
  const [people, report] = await Promise.all([
    listWagePeople(),
    getWageReport(month),
  ]);
  return (
    <WageManager people={people} report={report} month={month} today={today} />
  );
}
