import { cn, initials } from "@/lib/format";

const tones = {
  brand: "bg-brand-soft text-brand-dark",
  sun: "bg-sun-soft text-[#8a6107]",
  leaf: "bg-leaf-soft text-leaf",
  dark: "bg-espresso text-white",
  light: "bg-white/15 text-white",
};

export function Avatar({
  name,
  size = "md",
  tone = "brand",
  className,
}: {
  name: string;
  size?: "sm" | "md" | "lg";
  tone?: keyof typeof tones;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full font-bold",
        size === "sm" && "size-8 text-[11px]",
        size === "md" && "size-10 text-[13px]",
        size === "lg" && "size-12 text-base",
        tones[tone],
        className,
      )}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
