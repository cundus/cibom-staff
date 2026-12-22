"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, Send } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/client-api";
import {
  disablePush,
  enablePush,
  getPushSubscription,
  isAppleMobile,
  isPushSupported,
  syncPush,
} from "@/lib/push-client";

type Status = "checking" | "install" | "unsupported" | "blocked" | "off" | "on";

async function readStatus(): Promise<Status> {
  if (!isPushSupported()) return isAppleMobile() ? "install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return (await syncPush()) ? "on" : "off";
}

/** Tombol notifikasi untuk HP atau komputer yang sedang dipakai. */
export function PushNotificationCard({
  publicKey,
  isAdmin = true,
}: {
  publicKey: string;
  isAdmin?: boolean;
}) {
  const [status, setStatus] = useState<Status>("checking");
  const [busy, setBusy] = useState<"toggle" | "test" | null>(null);

  useEffect(() => {
    let active = true;
    readStatus()
      .catch((): Status => "off")
      .then((next) => {
        if (active) setStatus(next);
      });
    return () => {
      active = false;
    };
  }, []);

  async function toggle() {
    const turningOn = status !== "on";
    setBusy("toggle");
    const error = turningOn ? await enablePush(publicKey) : await disablePush();
    setBusy(null);
    if (error) {
      toast.error(error);
      if (Notification.permission === "denied") setStatus("blocked");
      return;
    }
    setStatus(turningOn ? "on" : "off");
    toast.success(
      turningOn
        ? "Notifikasi aktif di perangkat ini."
        : "Notifikasi dimatikan di perangkat ini.",
    );
  }

  async function sendTest() {
    setBusy("test");
    const subscription = await getPushSubscription();
    const result = await apiRequest("/api/push-subscriptions/test", {
      method: "POST",
      json: { endpoint: subscription?.endpoint },
    });
    setBusy(null);
    if (result.ok) {
      toast.success("Tes dikirim. Notifikasi muncul sebentar lagi.");
      return;
    }
    toast.error(result.error);
    if (!subscription || result.status === 410) {
      await subscription?.unsubscribe();
      setStatus("off");
    }
  }

  return (
    <section className="card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-base font-bold text-ink">
          Notifikasi di perangkat ini
        </h3>
        {status === "on" ? <Badge tone="success">Aktif</Badge> : null}
        {status === "off" ? <Badge tone="neutral">Belum aktif</Badge> : null}
      </div>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
        {isAdmin
          ? "Kabar langsung saat gerobak atau dapur meminta barang, barang yang diterima tidak sesuai, dan ada pengajuan produk atau cabang baru."
          : "Kabar langsung saat admin mengirim restock ke shift cabang kamu."}
      </p>

      {status === "install" ? <InstallGuide /> : null}
      {status === "unsupported" ? (
        <Info>
          Browser ini belum bisa menerima notifikasi. Buka CIBOM lewat Chrome.
        </Info>
      ) : null}
      {status === "blocked" ? (
        <Info>
          Notifikasi CIBOM diblokir di perangkat ini. Buka pengaturan
          notifikasi HP atau izin situs di browser, izinkan CIBOM, lalu buka
          lagi halaman ini.
        </Info>
      ) : null}

      {status === "on" || status === "off" ? (
        <div className="mt-3 grid gap-2 sm:flex">
          <Button
            type="button"
            variant={status === "on" ? "secondary" : "primary"}
            loading={busy === "toggle"}
            disabled={busy !== null}
            onClick={toggle}
          >
            {status === "on" ? (
              <BellOff className="size-4" />
            ) : (
              <Bell className="size-4" />
            )}
            {status === "on" ? "Matikan notifikasi" : "Aktifkan notifikasi"}
          </Button>
          {status === "on" ? (
            <Button
              type="button"
              variant="secondary"
              loading={busy === "test"}
              disabled={busy !== null}
              onClick={sendTest}
            >
              <Send className="size-4" />
              Kirim tes
            </Button>
          ) : null}
        </div>
      ) : null}

      {status !== "install" ? (
        <p className="mt-3 text-xs leading-relaxed text-[#a08c7b]">
          Aktifkan satu kali di setiap HP. Keluar dari akun menghentikan
          notifikasi di perangkat ini.
        </p>
      ) : null}
    </section>
  );
}

function Info({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-3 rounded-xl border border-line bg-[#fffaf3] px-3 py-2.5 text-sm leading-relaxed text-ink">
      {children}
    </p>
  );
}

function InstallGuide() {
  return (
    <div className="mt-3 rounded-xl border border-line bg-[#fffaf3] px-3 py-2.5 text-sm leading-relaxed text-ink">
      <p className="font-semibold">
        Di iPhone, CIBOM harus ditambahkan ke layar utama dulu:
      </p>
      <ol className="mt-1.5 list-decimal space-y-1 pl-5">
        <li>Buka CIBOM di Safari, lalu tekan tombol Bagikan.</li>
        <li>Pilih &ldquo;Tambah ke Layar Utama&rdquo;.</li>
        <li>Buka CIBOM dari ikon di layar utama dan masuk lagi.</li>
        <li>Buka Profil, lalu tekan &ldquo;Aktifkan notifikasi&rdquo;.</li>
      </ol>
      <p className="mt-1.5 text-xs text-muted-foreground">
        Perlu iOS 16.4 atau lebih baru.
      </p>
    </div>
  );
}
