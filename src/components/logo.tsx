import { cn } from "@/lib/format";

type LogoProps = {
  className?: string;
  markClassName?: string;
  wordClassName?: string;
  variant?: "dark" | "light";
  showTagline?: boolean;
  compact?: boolean;
};

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-[14px] bg-brand text-white shadow-[0_7px_16px_-8px_rgba(238,90,39,0.85)]",
        className,
      )}
    >
      <span className="absolute -top-3 -right-3 size-6 rounded-full bg-sun/80" />
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="relative size-6"
      >
        <path
          d="M4.3 9.3h15.4l-1.35-3.6a1 1 0 0 0-.94-.65H6.59a1 1 0 0 0-.94.65L4.3 9.3Z"
          fill="#FFD166"
        />
        <path
          d="M5.4 9.3v6.85c0 .65.53 1.18 1.18 1.18h10.84c.65 0 1.18-.53 1.18-1.18V9.3M3.8 9.3h16.4"
          stroke="white"
          strokeWidth="1.55"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M9.1 13.1h5.8"
          stroke="white"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <circle cx="8.4" cy="19.1" r="1.45" fill="#FFD166" stroke="white" strokeWidth="1.2" />
        <circle cx="15.6" cy="19.1" r="1.45" fill="#FFD166" stroke="white" strokeWidth="1.2" />
      </svg>
    </span>
  );
}

export function Logo({
  className,
  markClassName,
  wordClassName,
  variant = "dark",
  showTagline = false,
  compact = false,
}: LogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark className={markClassName} />
      <span className="flex flex-col leading-none">
        <span
          className={cn(
            "font-display text-[27px] font-extrabold tracking-[-0.03em]",
            variant === "light" ? "text-white" : "text-ink",
            compact && "text-2xl",
            wordClassName,
          )}
        >
          cibom
          <span className="text-sun">.</span>
        </span>
        {showTagline ? (
          <span
            className={cn(
              "mt-1 text-[10px] font-semibold tracking-[0.18em] uppercase",
              variant === "light" ? "text-white/50" : "text-muted-foreground",
            )}
          >
            Snack gerobak
          </span>
        ) : null}
      </span>
    </span>
  );
}
