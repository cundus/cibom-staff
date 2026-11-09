"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PrintButton({ label = "Cetak ringkasan" }: { label?: string }) {
  return (
    <Button
      variant="secondary"
      size="sm"
      className="no-print"
      onClick={() => window.print()}
    >
      <Printer className="size-3.5" />
      {label}
    </Button>
  );
}
