import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { getExpenseCategoryList } from "@/queries";
import { ExpenseCategoryManager } from "./category-manager";

export const metadata: Metadata = {
  title: "Kategori pengeluaran",
};

export default async function ExpenseCategoryPage() {
  await requireAdmin();
  const categories = await getExpenseCategoryList();
  return <ExpenseCategoryManager initialCategories={categories} />;
}
