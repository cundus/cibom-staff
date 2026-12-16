/** Layanan push resmi Chrome/Android, Firefox, Edge/Windows, dan Apple. */
const PUSH_HOSTS = ["fcm.googleapis.com", "jmt17.google.com"];
const PUSH_HOST_SUFFIXES = [
  ".push.services.mozilla.com",
  ".notify.windows.com",
  ".push.apple.com",
];

/**
 * Server mengirim permintaan ke alamat ini, jadi hanya layanan push resmi yang
 * diterima supaya tidak bisa diarahkan ke alamat lain.
 */
export function isAllowedPushEndpoint(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    (PUSH_HOSTS.includes(url.hostname) ||
      PUSH_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix)))
  );
}
