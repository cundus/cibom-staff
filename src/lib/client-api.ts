export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; fields?: Record<string, string>; status: number };

export async function apiRequest<T>(
  input: string,
  init?: RequestInit & { json?: unknown },
): Promise<ApiResult<T>> {
  try {
    const { json, ...rest } = init ?? {};
    const response = await fetch(input, {
      ...rest,
      headers: {
        ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
        ...rest.headers,
      },
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
    });

    const payload = (await response.json().catch(() => ({}))) as {
      error?: string;
      fields?: Record<string, string>;
    } & T;

    if (!response.ok) {
      return {
        ok: false,
        error: payload.error ?? "Terjadi kendala. Coba lagi.",
        fields: payload.fields,
        status: response.status,
      };
    }

    return { ok: true, data: payload };
  } catch {
    return {
      ok: false,
      error: "Koneksi terputus. Periksa jaringan lalu coba lagi.",
      status: 0,
    };
  }
}
