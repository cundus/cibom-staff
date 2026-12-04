"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  CircleAlert,
  KeyRound,
  LockKeyhole,
  RotateCcw,
  ShieldCheck,
  Undo2,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/client-api";
import { cn, formatDateTime } from "@/lib/format";
import {
  PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSION_META,
  ROLE_LABELS,
  ROLE_LEVELS,
  isPermissionLockedForRole,
  isRoleEditable,
  normalizeRolePermissions,
  type Permission,
  type Role,
} from "@/lib/permissions";
import type { RolePermissionOverview } from "@/queries/role-permissions";

type RolePermissionResponse = {
  role: Role;
  permissions: Permission[];
  updatedAt: string | null;
};

function samePermissions(
  a: readonly Permission[],
  b: readonly Permission[],
): boolean {
  return a.length === b.length && a.every((permission, i) => permission === b[i]);
}

function initialDrafts(
  roles: RolePermissionOverview[],
): Record<Role, Permission[]> {
  const drafts = {} as Record<Role, Permission[]>;
  for (const role of roles) drafts[role.role] = [...role.permissions];
  return drafts;
}

export function RoleManager({
  initialRoles,
  currentRole,
  currentUserName,
}: {
  initialRoles: RolePermissionOverview[];
  currentRole: Role;
  currentUserName: string;
}) {
  const router = useRouter();
  const [roles, setRoles] = useState(initialRoles);
  const [selected, setSelected] = useState<Role>(() => {
    const own = initialRoles.find(
      (role) => role.role === currentRole && isRoleEditable(role.role),
    );
    return (own ?? initialRoles.find((role) => role.role === "ADMIN") ??
      initialRoles[0]).role;
  });
  const [drafts, setDrafts] = useState<Record<Role, Permission[]>>(() =>
    initialDrafts(initialRoles),
  );
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [message, setMessage] = useState<
    { tone: "success" | "error"; text: string } | null
  >(null);

  const selectedRole =
    roles.find((role) => role.role === selected) ?? roles[0];
  const draft = drafts[selectedRole.role] ?? [...selectedRole.permissions];
  const editable = isRoleEditable(selectedRole.role);
  const dirty = !samePermissions(draft, selectedRole.permissions);
  const activeCount = draft.length;

  function selectRole(role: Role) {
    setSelected(role);
    setMessage(null);
  }

  function togglePermission(permission: Permission) {
    if (!editable) return;
    if (isPermissionLockedForRole(selectedRole.role, permission)) return;

    const next = draft.includes(permission)
      ? draft.filter((item) => item !== permission)
      : [...draft, permission];

    setDrafts((prev) => ({
      ...prev,
      [selectedRole.role]: normalizeRolePermissions(selectedRole.role, next),
    }));
    setMessage(null);
  }

  function applyResult(result: RolePermissionResponse) {
    setRoles((prev) =>
      prev.map((role) =>
        role.role === result.role
          ? {
              ...role,
              permissions: result.permissions,
              isCustomized: !samePermissions(
                result.permissions,
                role.defaultPermissions,
              ),
              updatedAt: result.updatedAt,
              updatedByName: result.updatedAt ? currentUserName : null,
            }
          : role,
      ),
    );
    setDrafts((prev) => ({
      ...prev,
      [result.role]: [...result.permissions],
    }));
  }

  async function save() {
    if (!dirty || !editable) return;
    setSaving(true);
    setMessage(null);

    const result = await apiRequest<RolePermissionResponse>(
      `/api/admin/roles/${selectedRole.role}`,
      { method: "PATCH", json: { permissions: draft } },
    );
    setSaving(false);

    if (!result.ok) {
      setMessage({ tone: "error", text: result.error });
      toast.error(result.error);
      return;
    }

    applyResult(result.data);
    const success = `Hak akses ${ROLE_LABELS[selectedRole.role]} berhasil disimpan.`;
    setMessage({ tone: "success", text: success });
    toast.success(success);
    router.refresh();
  }

  async function reset() {
    if (!editable) return;
    if (
      !window.confirm(
        `Kembalikan hak akses ${ROLE_LABELS[selectedRole.role]} ke bawaan sistem?`,
      )
    ) {
      return;
    }

    setResetting(true);
    setMessage(null);
    const result = await apiRequest<RolePermissionResponse>(
      `/api/admin/roles/${selectedRole.role}`,
      { method: "DELETE" },
    );
    setResetting(false);

    if (!result.ok) {
      setMessage({ tone: "error", text: result.error });
      toast.error(result.error);
      return;
    }

    applyResult(result.data);
    const success = `Hak akses ${ROLE_LABELS[selectedRole.role]} kembali ke bawaan.`;
    setMessage({ tone: "success", text: success });
    toast.success(success);
    router.refresh();
  }

  function cancelChanges() {
    setDrafts((prev) => ({
      ...prev,
      [selectedRole.role]: [...selectedRole.permissions],
    }));
    setMessage(null);
  }

  return (
    <div className="space-y-5">
      {/* Pemilih role */}
      <div
        role="tablist"
        aria-label="Pilih role"
        className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5"
      >
        {roles.map((role) => {
          const active = role.role === selectedRole.role;
          return (
            <button
              key={role.role}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectRole(role.role)}
              className={cn(
                "flex min-h-11 flex-col items-start gap-1 rounded-2xl border px-4 py-3 text-left transition focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none",
                active
                  ? "border-brand bg-brand-soft shadow-sm"
                  : "border-line bg-white hover:border-brand/40 hover:bg-[#fdf7ef]",
              )}
            >
              <span className="flex w-full items-center justify-between gap-2">
                <span
                  className={cn(
                    "text-sm font-bold",
                    active ? "text-brand-dark" : "text-ink",
                  )}
                >
                  {ROLE_LABELS[role.role]}
                </span>
                {role.role === "DEVELOPER" ? (
                  <LockKeyhole className="size-4 shrink-0 text-muted-foreground" />
                ) : null}
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                <Badge
                  tone={role.isCustomized ? "warning" : "neutral"}
                  className="px-2 py-0.5"
                >
                  {role.isCustomized ? "Kustom" : "Bawaan"}
                </Badge>
                <span className="text-xs font-medium text-muted-foreground">
                  Level {ROLE_LEVELS[role.role]}
                </span>
              </span>
              <span className="text-xs text-muted-foreground">
                {role.activeUserCount} dari {role.userCount} akun aktif
              </span>
            </button>
          );
        })}
      </div>

      {/* Detail role terpilih */}
      <section className="card overflow-hidden">
        <div className="border-b border-line/80 px-4 py-4 sm:px-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="grid size-10 place-items-center rounded-xl bg-brand-soft text-brand">
                  <KeyRound className="size-5" />
                </span>
                <div>
                  <h2 className="font-display text-lg leading-tight font-bold text-ink">
                    {ROLE_LABELS[selectedRole.role]}
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {activeCount} dari {PERMISSIONS.length} izin aktif · Level{" "}
                    {ROLE_LEVELS[selectedRole.role]}
                  </p>
                </div>
              </div>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <UsersRound className="size-3.5" />
                  {selectedRole.activeUserCount} akun aktif
                </span>
                <span>
                  {selectedRole.updatedAt
                    ? `Diubah ${formatDateTime(selectedRole.updatedAt)}${
                        selectedRole.updatedByName
                          ? ` oleh ${selectedRole.updatedByName}`
                          : ""
                      }`
                    : "Belum pernah dikustomisasi"}
                </span>
              </p>
            </div>

            {selectedRole.isCustomized && editable ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={reset}
                loading={resetting}
                disabled={saving}
              >
                <RotateCcw className="size-4" />
                Reset bawaan
              </Button>
            ) : null}
          </div>
        </div>

        {!editable ? (
          <div className="border-b border-line/80 bg-sun-soft px-4 py-3 sm:px-5">
            <p className="flex items-start gap-2 text-sm text-[#6b4e08]">
              <ShieldCheck className="mt-0.5 size-4 shrink-0" />
              <span>
                <span className="font-bold">Role Developer terkunci.</span>{" "}
                Seluruh akses selalu aktif dan tidak dapat diubah demi keamanan
                sistem serta jalur pemulihan.
              </span>
            </p>
          </div>
        ) : null}

        <div className="space-y-5 px-4 py-4 sm:px-5 sm:py-5">
          {Object.entries(PERMISSION_GROUPS).map(([group, permissions]) => {
            const granted = permissions.filter((permission) =>
              draft.includes(permission),
            ).length;

            return (
              <div key={group}>
                <div className="mb-2 flex items-center justify-between gap-2 px-1">
                  <h3 className="text-sm font-bold text-ink">{group}</h3>
                  <span className="text-xs font-semibold text-muted-foreground">
                    {granted}/{permissions.length}
                  </span>
                </div>

                <div className="divide-y divide-line/70 overflow-hidden rounded-2xl border border-line/80">
                  {permissions.map((permission) => {
                    const lock = isPermissionLockedForRole(
                      selectedRole.role,
                      permission,
                    );
                    const checked = draft.includes(permission);
                    const disabled = lock !== null || !editable;
                    const meta = PERMISSION_META[permission];

                    return (
                      <button
                        key={permission}
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        aria-label={meta.label}
                        disabled={disabled}
                        onClick={() => togglePermission(permission)}
                        className={cn(
                          "flex min-h-14 w-full items-start gap-3 px-3 py-3 text-left transition sm:items-center sm:px-4",
                          disabled
                            ? "cursor-not-allowed bg-[#fbf6ef]"
                            : "hover:bg-[#fdf7ef]",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition sm:mt-0",
                            checked ? "bg-brand" : "bg-[#d9cbbd]",
                            disabled && "opacity-70",
                          )}
                        >
                          <span
                            className={cn(
                              "grid size-5 place-items-center rounded-full bg-white shadow transition",
                              checked ? "translate-x-5" : "translate-x-0.5",
                            )}
                          >
                            {checked ? (
                              <Check className="size-3 text-brand" />
                            ) : null}
                          </span>
                        </span>

                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-ink">
                              {meta.label}
                            </span>
                            {lock === "always_on" ? (
                              <Badge
                                tone="brand"
                                className="px-1.5 py-0.5 text-xs"
                              >
                                <LockKeyhole className="size-3" />
                                Wajib aktif
                              </Badge>
                            ) : null}
                            {lock === "always_off" ? (
                              <Badge
                                tone="neutral"
                                className="px-1.5 py-0.5 text-xs"
                              >
                                <LockKeyhole className="size-3" />
                                Khusus Developer
                              </Badge>
                            ) : null}
                          </span>
                          <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                            {meta.description}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="sticky bottom-16 z-20 border-t border-line/80 bg-canvas/95 px-4 py-3 backdrop-blur sm:px-5 lg:bottom-0">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-h-6 text-sm">
              {message ? (
                <p
                  role={message.tone === "error" ? "alert" : "status"}
                  className={cn(
                    "flex items-start gap-1.5 font-medium",
                    message.tone === "error"
                      ? "text-berry"
                      : "text-leaf",
                  )}
                >
                  {message.tone === "error" ? (
                    <CircleAlert className="mt-0.5 size-4 shrink-0" />
                  ) : (
                    <Check className="mt-0.5 size-4 shrink-0" />
                  )}
                  <span>{message.text}</span>
                </p>
              ) : (
                <p className="flex items-center gap-1.5 text-muted-foreground">
                  {!editable ? (
                    <>
                      <LockKeyhole className="size-4" />
                      Role ini terkunci untuk keamanan sistem.
                    </>
                  ) : dirty ? (
                    <>
                      <AlertTriangle className="size-4 text-[#b5810a]" />
                      Ada perubahan belum disimpan.
                    </>
                  ) : (
                    <>
                      <Check className="size-4 text-leaf" />
                      Hak akses sudah sesuai.
                    </>
                  )}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                onClick={cancelChanges}
                disabled={!dirty || saving || resetting}
                className="flex-1 sm:flex-none"
              >
                <Undo2 className="size-4" />
                Batalkan
              </Button>
              <Button
                size="md"
                onClick={save}
                loading={saving}
                disabled={!dirty || !editable || resetting}
                className="flex-1 sm:flex-none"
              >
                Simpan perubahan
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
