"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export function DataTableRow({
  href,
  className,
  children,
}: {
  href?: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();

  function handleClick(event: React.MouseEvent<HTMLTableRowElement>) {
    if (!href) return;
    if (event.defaultPrevented) return;
    if (event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    if (window.getSelection()?.toString()) return;
    const target = event.target as HTMLElement | null;
    if (
      target?.closest(
        "a, button, input, select, textarea, label, [role='button'], [role='link']",
      )
    ) {
      return;
    }
    router.push(href);
  }

  if (!href) {
    return <TableRow className={className}>{children}</TableRow>;
  }

  return (
    <TableRow
      className={cn(className, "cursor-pointer")}
      onClick={handleClick}
    >
      {children}
    </TableRow>
  );
}
