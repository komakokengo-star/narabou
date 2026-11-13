const GATEWAY_URL = "https://connector-gateway.lovable.dev/google_maps/places/v1";

// Short, bounded isolate-local cache. Only public place data, never user profiles.
const cache = new Map<string, { expires: number; value: unknown }>();
const pending = new Map<string, Promise<unknown>>();

export async function requestPlaces<T>(path: string, mask: string, body?: Record<string, unknown>): Promise<T> {
  const lovableKey = process.env["LOVABLE_API_KEY"];
  const connectionKey = process.env["GOOGLE_MAPS_API_KEY_1"] || process.env["GOOGLE_MAPS_API_KEY"];
  if (!lovableKey || !connectionKey) throw new Error("Google Maps 接続が未設定です。");
  const cacheKey = JSON.stringify([path, mask, body]);
  const cached = cache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.value as T;
  const inFlight = pending.get(cacheKey);
  if (inFlight) return inFlight as Promise<T>;
  const task = (async () => {
    const response = await fetch(`${GATEWAY_URL}/${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${lovableKey}`,
        "X-Connection-Api-Key": connectionKey,
        "X-Goog-FieldMask": mask,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      const text = await response.text();
      console.error(`Google Maps failed [${response.status}]: ${text}`);
      if (response.status === 403) {
        let reason: string | undefined;
        try {
          const parsed = JSON.parse(text) as { error?: { details?: Array<{ reason?: string }> } };
          reason = parsed.error?.details?.find((d) => d.reason)?.reason;
        } catch { /* Preserve the original status/body below. */ }
        if (reason === "API_KEY_HTTP_REFERRER_BLOCKED") {
          throw new Error(`Google Maps [403]: サーバー用キーの参照元制限をGoogle Cloudで「なし」または「IPアドレス」に変更してください。 ${text}`);
        }
        if (reason === "API_KEY_SERVICE_BLOCKED") {
          throw new Error(`Google Maps [403]: Google Cloudでサーバー用キーにPlaces API (New)を許可してください。 ${text}`);
        }
      }
      throw new Error(`Google Maps [${response.status}]: ${text}`);
    }
    const value = await response.json() as T;
    if (cache.size >= 200) cache.clear();
    cache.set(cacheKey, { expires: Date.now() + 60000, value });
    return value;
  })();
  pending.set(cacheKey, task);
  try { return await task; } finally { pending.delete(cacheKey); }
}