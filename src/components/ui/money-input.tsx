"use client";

import { forwardRef, type InputHTMLAttributes } from "react";
import { cn, formatNumber } from "@/lib/format";

type MoneyInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "type" | "size"
> & {
  value: number;
  onValueChange: (value: number) => void;
  containerClassName?: string;
  inputClassName?: string;
  size?: "md" | "lg";
};

export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(
  function MoneyInput(
    {
      value,
      onValueChange,
      className,
      containerClassName,
      inputClassName,
      size = "md",
      placeholder = "0",
      ...props
    },
    ref,
  ) {
    const display = value > 0 ? formatNumber(value) : "";

    function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
      const digits = event.target.value.replace(/\D/g, "").slice(0, 12);
      const next = digits ? Number(digits) : 0;
      onValueChange(Number.isSafeInteger(next) ? next : 0);
    }

    return (
      <div
        className={cn(
          "relative flex items-center rounded-xl border border-line bg-white transition focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/10 hover:border-[#dccbbb]",
          containerClassName,
        )}
      >
        <span
          className={cn(
            "shrink-0 pl-3.5 font-semibold text-muted-foreground",
            size === "lg" ? "text-base" : "text-sm",
          )}
        >
          Rp
        </span>
        <input
          ref={ref}
          type="text"
          inputMode="numeric"
          value={display}
          onChange={handleChange}
          placeholder={placeholder}
          className={cn(
            "w-full min-w-0 bg-transparent pr-3.5 pl-2 font-semibold tracking-[-0.01em] text-ink outline-none placeholder:font-normal placeholder:text-[#b9a899]",
            size === "lg" ? "min-h-12 text-2xl sm:min-h-[58px]" : "min-h-11 text-base sm:min-h-10 sm:text-sm",
            inputClassName,
            className,
          )}
          {...props}
        />
      </div>
    );
  },
);
