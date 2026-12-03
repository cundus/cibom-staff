import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

/**
 * Tombol CIBOM. Varian brand (`primary`, `dark`, `sun`, ...) dipakai di kode aplikasi.
 * Alias shadcn (`default`, `outline`, `destructive`, `link`) dan ukuran shadcn
 * (`xs`, `icon-sm`, ...) disediakan agar komponen shadcn yang mengimpor
 * `buttonVariants` langsung tampil sesuai brand.
 */
const buttonVariants = cva("btn [&_svg]:pointer-events-none [&_svg]:shrink-0", {
  variants: {
    variant: {
      primary: "btn-primary",
      secondary: "btn-secondary",
      ghost: "btn-ghost",
      dark: "btn-dark",
      danger: "btn-danger",
      sun: "btn-sun",
      // alias shadcn
      default: "btn-primary",
      outline: "btn-secondary",
      destructive: "btn-danger",
      link: "h-auto px-0 text-brand underline-offset-4 hover:underline",
    },
    size: {
      sm: "min-h-10 px-3 text-[13px] sm:min-h-9",
      md: "min-h-11 px-4 text-sm sm:min-h-10",
      lg: "min-h-12 px-5 text-[15px]",
      icon: "size-10 shrink-0",
      // alias shadcn
      default: "min-h-11 px-4 text-sm sm:min-h-10",
      xs: "h-7 gap-1 rounded-lg px-2 text-xs",
      "icon-xs": "size-7 shrink-0 rounded-lg",
      "icon-sm": "size-9 shrink-0",
      "icon-lg": "size-12 shrink-0",
    },
  },
  defaultVariants: {
    variant: "primary",
    size: "md",
  },
});

type ButtonVariantProps = VariantProps<typeof buttonVariants>;

/** Kelas tombol untuk elemen non-button, mis. `<Link className={buttonClass(...)}>`. */
export function buttonClass({
  variant,
  size,
  className,
}: ButtonVariantProps & { className?: string } = {}) {
  return cn(buttonVariants({ variant, size }), className);
}

type ButtonProps = ComponentProps<"button"> &
  ButtonVariantProps & {
    loading?: boolean;
    /** Render sebagai child (mis. `<Link>`) dengan gaya tombol. */
    asChild?: boolean;
  };

export function Button({
  className,
  variant,
  size,
  loading = false,
  asChild = false,
  disabled,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  const classes = buttonClass({ variant, size, className });

  if (asChild) {
    return (
      <Slot.Root data-slot="button" className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }

  return (
    <button
      data-slot="button"
      type={type}
      disabled={disabled || loading}
      className={classes}
      {...props}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" /> : null}
      {children}
    </button>
  );
}

export { buttonVariants };
