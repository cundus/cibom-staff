"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CircleAlert,
  LoaderCircle,
  MapPin,
  RefreshCw,
  SwitchCamera,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import {
  LOCATION_ISSUE_LABELS,
  type AttendanceKind,
  type LocationIssue,
} from "@/lib/attendance";
import { apiRequest } from "@/lib/client-api";
import { compressImage } from "@/lib/image-compress";

type LocationResult =
  | { latitude: number; longitude: number; accuracy: number }
  | { issue: LocationIssue };

type AttendancePayload = {
  photo: File | null;
  photoIssue: string;
  location: LocationResult;
};

const PHOTO_MAX_EDGE = 960;

function readPosition(options: PositionOptions) {
  return new Promise<LocationResult>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
        }),
      (error) =>
        resolve({
          issue:
            error.code === error.PERMISSION_DENIED ? "DENIED" : "UNAVAILABLE",
        }),
      options,
    );
  });
}

/** GPS dulu; di tempat yang sinyalnya lemah pakai perkiraan dari jaringan. */
async function readLocation(): Promise<LocationResult> {
  if (!("geolocation" in navigator)) return { issue: "UNSUPPORTED" };
  const precise = await readPosition({
    enableHighAccuracy: true,
    timeout: 12_000,
    maximumAge: 0,
  });
  if (!("issue" in precise) || precise.issue === "DENIED") return precise;
  return readPosition({
    enableHighAccuracy: false,
    timeout: 6_000,
    maximumAge: 60_000,
  });
}

/** Foto dan lokasi absen yang belum dikirim. */
export function useAttendanceCapture() {
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [photoIssue, setPhotoIssue] = useState("");
  const [location, setLocation] = useState<LocationResult | null>(null);
  const [locating, setLocating] = useState(false);
  const locationRequest = useRef<Promise<LocationResult> | null>(null);

  const locate = useCallback(() => {
    setLocating(true);
    const request = readLocation().then((result) => {
      setLocation(result);
      setLocating(false);
      return result;
    });
    locationRequest.current = request;
    return request;
  }, []);

  const url = photo?.url;
  useEffect(() => {
    if (!url) return;
    return () => URL.revokeObjectURL(url);
  }, [url]);

  return {
    photo,
    photoIssue,
    location,
    locating,
    /** Boleh dikirim: ada foto, atau ada alasan tanpa foto. */
    ready: Boolean(photo) || photoIssue.trim().length >= 5,
    setPhoto: (file: File | null) =>
      setPhoto(file ? { file, url: URL.createObjectURL(file) } : null),
    setPhotoIssue,
    locate,
    async collect(): Promise<AttendancePayload> {
      return {
        photo: photo?.file ?? null,
        photoIssue: photoIssue.trim(),
        location: await (locationRequest.current ?? locate()),
      };
    },
  };
}

export type AttendanceCaptureState = ReturnType<typeof useAttendanceCapture>;

export function sendAttendance(
  shiftId: string,
  kind: AttendanceKind,
  { photo, photoIssue, location }: AttendancePayload,
) {
  const body = new FormData();
  body.append("kind", kind);
  if (photo) body.append("photo", photo, photo.name);
  else body.append("photoIssue", photoIssue);
  if ("issue" in location) {
    body.append("locationIssue", location.issue);
  } else {
    body.append("latitude", String(location.latitude));
    body.append("longitude", String(location.longitude));
    body.append("accuracy", String(location.accuracy));
  }
  return apiRequest<{ recordedAt: string }>(
    `/api/shifts/${shiftId}/attendance`,
    { method: "POST", body },
  );
}

/**
 * Kamera langsung di halaman, tanpa pilihan galeri, supaya fotonya memang
 * diambil saat itu. Bila kamera bermasalah, staff menulis alasannya.
 */
export function AttendanceCapture({
  capture,
}: {
  capture: AttendanceCaptureState;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [starting, setStarting] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [noPhoto, setNoPhoto] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const mounted = useRef(true);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOn(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function startCamera(nextFacing = facing) {
    if (starting) return;
    setStarting(true);
    setCameraError(null);
    if (!capture.location || "issue" in capture.location) void capture.locate();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("unsupported");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing, width: { ideal: 1280 } },
        audio: false,
      });
      if (!mounted.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      setFacing(nextFacing);
      setNoPhoto(false);
      setCameraOn(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch (error) {
      stopCamera();
      setNoPhoto(true);
      setCameraError(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "Izin kamera ditolak. Izinkan kamera di pengaturan browser, lalu coba lagi. Bila tetap tidak bisa, tulis alasannya."
          : "Kamera tidak bisa dibuka. Coba lagi, atau tulis alasannya.",
      );
    } finally {
      if (mounted.current) setStarting(false);
    }
  }

  async function takePhoto() {
    const video = videoRef.current;
    if (!video?.videoWidth) {
      setCameraError("Gambar kamera belum muncul. Tunggu sebentar lalu coba lagi.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9),
    );
    if (!blob) {
      setCameraError("Foto gagal diambil. Coba lagi, atau tulis alasannya.");
      setNoPhoto(true);
      return;
    }
    const file = await compressImage(
      new File([blob], "absen.jpg", { type: "image/jpeg" }),
      { maxEdge: PHOTO_MAX_EDGE },
    );
    stopCamera();
    setCameraError(null);
    setNoPhoto(false);
    capture.setPhotoIssue("");
    capture.setPhoto(file);
  }

  const { location } = capture;

  return (
    <div className="space-y-3">
      <div
        className={
          cameraOn
            ? "relative overflow-hidden rounded-2xl bg-espresso"
            : "hidden"
        }
      >
        <video
          ref={videoRef}
          playsInline
          muted
          aria-label="Gambar kamera"
          className={`aspect-[3/4] max-h-[55dvh] w-full object-cover ${
            facing === "user" ? "-scale-x-100" : ""
          }`}
        />
        <button
          type="button"
          onClick={() =>
            void startCamera(facing === "user" ? "environment" : "user")
          }
          disabled={starting}
          aria-label="Ganti kamera depan atau belakang"
          className="absolute top-3 right-3 grid size-11 place-items-center rounded-full bg-espresso/60 text-white"
        >
          <SwitchCamera className="size-5" />
        </button>
      </div>

      {cameraOn ? (
        <Button
          type="button"
          className="h-12 w-full"
          onClick={() => void takePhoto()}
        >
          <Camera className="size-4" />
          Ambil foto
        </Button>
      ) : capture.photo ? (
        <div className="space-y-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={capture.photo.url}
            alt="Foto absen kamu"
            className="max-h-[45dvh] w-full rounded-2xl bg-espresso object-contain"
          />
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            loading={starting}
            onClick={() => {
              capture.setPhoto(null);
              void startCamera();
            }}
          >
            <RefreshCw className="size-4" />
            Foto ulang
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="secondary"
          className="h-12 w-full"
          loading={starting}
          onClick={() => void startCamera()}
        >
          <Camera className="size-4" />
          Buka kamera
        </Button>
      )}

      {cameraError ? (
        <p
          role="alert"
          className="flex items-start gap-1.5 text-sm leading-relaxed font-medium text-berry"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          {cameraError}
        </p>
      ) : null}

      {capture.photo ? null : noPhoto ? (
        <Field label="Alasan tidak bisa foto" htmlFor="attendance-issue" required>
          <Textarea
            id="attendance-issue"
            value={capture.photoIssue}
            onChange={(event) => capture.setPhotoIssue(event.target.value)}
            placeholder="mis. kamera HP rusak"
            maxLength={200}
            className="min-h-[64px]"
          />
        </Field>
      ) : (
        <button
          type="button"
          onClick={() => {
            stopCamera();
            setNoPhoto(true);
            if (!capture.location) void capture.locate();
          }}
          className="min-h-11 w-full text-sm font-semibold text-muted-foreground underline underline-offset-4"
        >
          Kamera tidak bisa dipakai
        </button>
      )}

      {capture.locating ? (
        <p
          role="status"
          className="flex items-center gap-1.5 text-sm text-muted-foreground"
        >
          <LoaderCircle className="size-4 animate-spin" />
          Membaca lokasi…
        </p>
      ) : location ? (
        "issue" in location ? (
          <div className="flex items-start justify-between gap-2 text-sm leading-relaxed text-[#8a6107]">
            <span className="flex items-start gap-1.5">
              <MapPin className="mt-0.5 size-4 shrink-0" />
              {LOCATION_ISSUE_LABELS[location.issue]}. Absen tetap bisa dikirim.
            </span>
            <button
              type="button"
              onClick={() => void capture.locate()}
              className="min-h-11 shrink-0 font-semibold underline underline-offset-4"
            >
              Coba lagi
            </button>
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-sm text-leaf">
            <MapPin className="size-4" />
            Lokasi terbaca
          </p>
        )
      ) : null}
    </div>
  );
}
