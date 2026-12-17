"use client";

import {
  useId,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest, type ApiResult } from "@/lib/client-api";
import { cn } from "@/lib/utils";

/** Panjang minimum alasan reversal; sama dengan validasi service. */
export const REVERSAL_REASON_MIN = 10;

export type ReversalImpact = {
  label: string;
  value: string;
  tone?: "default" | "danger";
};

export type ReversalDialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  /** Ringkasan dampak nominal/status yang akan berubah. */
  impact?: ReversalImpact[];
  warning?: ReactNode;
  warningTone?: "warning" | "danger";
  reasonLabel?: string;
  reasonPlaceholder?: string;
  confirmLabel?: string;
  actionTone?: "default" | "danger";
  endpoint: string;
  method?: "PATCH" | "POST" | "DELETE";
  /** Field tambahan di luar `reason`. */
  payload?: Record<string, unknown>;
  successMessage: string;
  onSuccess?: () => void;
};

/**
 * Dialog koreksi/reversal bersama untuk R02–R08: alasan wajib, ringkasan
 * dampak, konfirmasi, lalu pesan error 403/409 yang bisa ditindaklanjuti.
 */
export function ReversalDialog(props: ReversalDialogProps) {
  if (!props.open) return null;
  return <ReversalDialogContent {...props} />;
}

function ReversalDialogContent({
  open,
  onClose,
  title,
  description,
  impact,
  warning,
  warningTone = "warning",
  reasonLabel = "Alasan koreksi",
  reasonPlaceholder,
  confirmLabel = "Simpan koreksi",
  actionTone = "default",
  endpoint,
  method = "PATCH",
  payload,
  successMessage,
  onSuccess,
}: ReversalDialogProps) {
  const router = useRouter();
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (saving) return;
    const trimmed = reason.trim();
    if (trimmed.length < REVERSAL_REASON_MIN) {
      setError(`Tulis alasan minimal ${REVERSAL_REASON_MIN} karakter.`);
      return;
    }

    setSaving(true);
    setError(null);
    const result = await apiRequest(endpoint, {
      method,
      json: { ...payload, reason: trimmed },
    });
    setSaving(false);

    if (!result.ok) {
      setError(reversalErrorMessage(result));
      if (result.status === 409) router.refresh();
      return;
    }

    onSuccess?.();
    onClose();
    toast.success(successMessage);
    router.refresh();
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={title}
      description={description}
      size="sm"
      footer={
        <div className="flex gap-2">
          <Button
            variant="secondary"
            className="flex-1"
            onClick={onClose}
            disabled={saving}
          >
            Batal
          </Button>
          <Button
            variant={actionTone === "danger" ? "danger" : "primary"}
            className="flex-1"
            onClick={submit}
            loading={saving}
            disabled={saving}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {impact && impact.length > 0 ? (
          <dl className="space-y-1 rounded-xl border border-line/80 bg-[#fffaf3] px-3 py-2.5 text-sm">
            {impact.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between gap-3"
              >
                <dt className="text-muted-foreground">{item.label}</dt>
                <dd
                  className={cn(
                    "font-bold",
                    item.tone === "danger" ? "text-berry" : "text-ink",
                  )}
                >
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}

        {warning ? (
          <div
            className={cn(
              "flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm leading-relaxed",
              warningTone === "danger"
                ? "bg-berry-soft text-berry"
                : "bg-sun-soft text-[#8a6107]",
            )}
          >
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>{warning}</span>
          </div>
        ) : null}

        <Field label={reasonLabel} htmlFor={reasonId} required>
          <Textarea
            id={reasonId}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setError(null);
            }}
            maxLength={300}
            placeholder={reasonPlaceholder}
            className="min-h-[72px]"
            autoFocus
          />
        </Field>
        {error ? (
          <p role="alert" className="text-sm font-semibold text-berry">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

type ButtonProps = ComponentProps<typeof Button>;

type ReversalActionProps = Omit<ReversalDialogProps, "open" | "onClose"> & {
  triggerLabel: string;
  triggerIcon?: ReactNode;
  triggerVariant?: ButtonProps["variant"];
  triggerSize?: ButtonProps["size"];
  triggerClassName?: string;
  disabled?: boolean;
};

/** Tombol pemicu + {@link ReversalDialog} dengan state buka/tutup internal. */
export function ReversalAction({
  triggerLabel,
  triggerIcon,
  triggerVariant = "secondary",
  triggerSize = "sm",
  triggerClassName,
  disabled,
  ...dialogProps
}: ReversalActionProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant={triggerVariant}
        size={triggerSize}
        className={cn("min-h-11 sm:min-h-9", triggerClassName)}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {triggerIcon}
        {triggerLabel}
      </Button>
      <ReversalDialog
        {...dialogProps}
        open={open}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

function reversalErrorMessage(
  result: Extract<ApiResult<unknown>, { ok: false }>,
) {
  const base = result.fields?.reason ?? result.error;
  if (result.status === 401) {
    return "Sesi berakhir. Masuk kembali lalu ulangi koreksi.";
  }
  if (result.status === 404) {
    return `${base} Muat ulang halaman lalu coba lagi.`;
  }
  if (result.status === 409) {
    return `${base} Muat ulang halaman untuk melihat status terbaru.`;
  }
  return base;
}
