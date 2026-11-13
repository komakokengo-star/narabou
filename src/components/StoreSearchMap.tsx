import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "react-i18next";
import { AvailabilityCount } from "@/components/AvailabilityCount";
import { Button } from "@/components/ui/button";
import { Search } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { autocompletePlaces, getPlaceDetails, searchPlaces } from "@/lib/maps-places.functions";

declare global {
  interface Window {
    google?: any;
    __gmapsLoading?: Promise<void>;
    __gmapsInitCb?: () => void;
    gm_authFailure?: () => void;
  }
}

const FALLBACK_BROWSER_KEY = import.meta.env['VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_BROWSER_KEY'] as string | undefined;
const TRACKING_ID = import.meta.env['VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_TRACKING_ID'] as string | undefined;

// City centers and representative store examples for the search field.
const CITIES = [
  { name: "東京", lat: 35.6812, lng: 139.7671, example: "六厘舎 東京駅店", exampleEn: "Rokurinsha Tokyo Station" },
  { name: "横浜", lat: 35.4658, lng: 139.6223, example: "崎陽軒 本店", exampleEn: "Kiyoken Main Store" },
  { name: "名古屋", lat: 35.1709, lng: 136.8815, example: "矢場とん 矢場町本店", exampleEn: "Yabaton Yabacho Main Store" },
  { name: "大阪", lat: 34.7025, lng: 135.4959, example: "551蓬莱 本店", exampleEn: "551 Horai Main Store" },
  { name: "京都", lat: 34.9858, lng: 135.7588, example: "出町ふたば", exampleEn: "Demachi Futaba" },
  { name: "神戸", lat: 34.6946, lng: 135.1955, example: "老祥記", exampleEn: "Roshoki" },
  { name: "札幌", lat: 43.0687, lng: 141.3508, example: "えびそば一幻 総本店", exampleEn: "Ebisoba Ichigen Main Store" },
  { name: "仙台", lat: 38.2601, lng: 140.8822, example: "牛たん炭焼 利久 仙台駅店", exampleEn: "Rikyu Sendai Station" },
  { name: "広島", lat: 34.3978, lng: 132.4753, example: "お好み焼 みっちゃん総本店 八丁堀本店", exampleEn: "Micchan Sohonten Hatchobori Main Store" },
  { name: "福岡", lat: 33.5904, lng: 130.4017, example: "一蘭 天神西通り店", exampleEn: "Ichiran Tenjin Nishidori" },
] as const;
const CITY_KEY = "narabou.city";

async function resolveBrowserKey(): Promise<{ key?: string; channel?: string }> {
  const customDomain = window.location.hostname === "narabou.jp" || window.location.hostname.endsWith(".narabou.jp");
  try {
    const res = await fetch("/api/public/maps-config");
    if (res.ok) {
      const json = (await res.json()) as { key?: string | null; channel?: string | null };
      if (json.key) return { key: json.key, channel: json.channel || TRACKING_ID };
    }
  } catch {
    // ignore and fall back
  }
  if (customDomain) throw new Error("app.narabou.jp 用のGoogle Mapsブラウザキーが未設定です。");
  return { key: FALLBACK_BROWSER_KEY, channel: TRACKING_ID };
}

function loadGoogleMaps(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.google?.maps?.importLibrary) return Promise.resolve();
  if (window.__gmapsLoading) return window.__gmapsLoading;

  window.__gmapsLoading = new Promise<void>((resolve, reject) => {
    // Google calls this when the key is rejected (e.g. RefererNotAllowedMapError);
    // without it the map just stays blank with no message.
    window.gm_authFailure = () => {
      window.dispatchEvent(new CustomEvent("narabou:gmaps-auth-failure"));
    };
    window.__gmapsInitCb = () => resolve();
    const timeout = window.setTimeout(() => reject(new Error("地図の読み込みが時間切れになりました。")), 20000);
    window.__gmapsInitCb = () => { window.clearTimeout(timeout); resolve(); };
    resolveBrowserKey().then(({ key, channel }) => {
      if (!key) {
        reject(new Error("Google Maps browser key missing"));
        return;
      }
      const s = document.createElement("script");
      const params = new URLSearchParams({
        key,
        v: "weekly",
        language: "ja",
        region: "JP",
        loading: "async",
        callback: "__gmapsInitCb",
      });
      if (channel) params.set("channel", channel);
      s.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
      s.async = true;
      s.onerror = () => reject(new Error("Failed to load Google Maps"));
      document.head.appendChild(s);
    }).catch(reject);
  }).catch((e) => { window.__gmapsLoading = undefined; throw e; });
  return window.__gmapsLoading;
}


interface Props {
  storeName: string;
  storeAddress: string;
  onChange: (v: { storeName: string; storeAddress: string; lat?: number; lng?: number }) => void;
}

export function StoreSearchMap({ storeName, storeAddress, onChange }: Props) {
  const { t, i18n } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const mapDivRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const sessionTokenRef = useRef<string | null>(null);
  const searchVersion = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const autocomplete = useServerFn(autocompletePlaces);
  const details = useServerFn(getPlaceDetails);
  const textSearch = useServerFn(searchPlaces);
  const language = i18n.language === "en" ? "en" : i18n.language === "ko" ? "ko" : i18n.language.startsWith("zh") ? "zh-TW" : "ja";
  function sessionToken() {
    if (!sessionTokenRef.current) sessionTokenRef.current = crypto.randomUUID();
    return sessionTokenRef.current;
  }
  const [suggestions, setSuggestions] = useState<Array<{ placeId: string; text: string }>>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cityIdx, setCityIdx] = useState(CITIES.length - 1);
  const center = { lat: CITIES[cityIdx].lat, lng: CITIES[cityIdx].lng };

  useEffect(() => {
    const value = window.localStorage.getItem(CITY_KEY);
    const saved = value == null ? -1 : Number(value);
    if (Number.isInteger(saved) && saved >= 0 && saved < CITIES.length) setCityIdx(saved);
  }, []);

  useEffect(() => {
    if (mapRef.current) mapRef.current.panTo(center);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cityIdx, ready]);

  useEffect(() => {
    const onAuthFailure = () =>
      setError("地図を表示できませんでした（Google Mapsのキー設定でこのサイトが許可されていません）。店舗名の検索・選択はそのまま使えます。");
    window.addEventListener("narabou:gmaps-auth-failure", onAuthFailure);
    return () => window.removeEventListener("narabou:gmaps-auth-failure", onAuthFailure);
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps()
      .then(async () => {
        if (cancelled) return;
        const { Map } = await window.google.maps.importLibrary("maps");
        if (cancelled || !mapDivRef.current) return;
        mapRef.current = new Map(mapDivRef.current, {
          center,
          zoom: 13,
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
          styles: [{ featureType: "poi", stylers: [{ visibility: "off" }] }],
        });
        setReady(true);
      })
      .catch((e) => { if (!cancelled) setError(e.message); });
    return () => {
      cancelled = true;
      markerRef.current?.setMap(null);
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      searchVersion.current += 1;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  async function fetchSuggestions(value: string, version: number, explicit = false) {
    if (value.trim().length < 2) return;
    setLoading(true);
    try {
      const data = { input: value.trim(), center, language };
      const list = explicit
        ? await textSearch({ data })
        : await autocomplete({ data: { ...data, sessionToken: sessionToken() } });
      if (!mounted.current || version !== searchVersion.current) return;
      setSuggestions(list);
      setOpen(true);
      if (explicit && !list.length) setError("該当する店舗が見つかりませんでした。");
    } catch (e) {
      if (mounted.current && version === searchVersion.current) setError(e instanceof Error ? e.message : "店舗検索に失敗しました。");
    } finally {
      if (mounted.current && version === searchVersion.current) setLoading(false);
    }
  }

  function scheduleSearch(value: string) {
    const version = ++searchVersion.current;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setSuggestions([]);
    setLoading(false);
    setError(null);
    if (value.trim().length >= 2) debounceRef.current = setTimeout(() => fetchSuggestions(value, version), 300);
  }

  async function selectPlace(placeId: string, displayText: string) {
    setOpen(false);
    setSuggestions([]);
    ++searchVersion.current;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setLoading(true);
    try {
      const place = await details({ data: { placeId, sessionToken: sessionToken(), language } });
      if (!mounted.current) return;
      const name = place.storeName || displayText;
      const address = place.storeAddress;
      const { lat, lng } = place;
      onChange({ storeName: name, storeAddress: address, lat, lng });

      if (mapRef.current && lat != null && lng != null) {
        mapRef.current.panTo({ lat, lng });
        mapRef.current.setZoom(17);
        if (markerRef.current) markerRef.current.setMap(null);
        markerRef.current = new window.google.maps.Marker({
          map: mapRef.current,
          position: { lat, lng },
          title: name,
        });
        markerRef.current.addListener("click", () => {
          if (address) onChange({ storeName: name, storeAddress: address, lat, lng });
        });
      }
      setError(null);
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : "店舗情報を取得できませんでした。");
    } finally {
      sessionTokenRef.current = null;
      if (mounted.current) setLoading(false);
    }
  }

  return (
    <div className="space-y-3 sm:col-span-2">
      <div>
        <Label htmlFor="city-select">エリア</Label>
        <select
          id="city-select"
          value={cityIdx}
          onChange={(e) => {
            const i = Number(e.target.value);
            setCityIdx(i);
            ++searchVersion.current;
            if (debounceRef.current) clearTimeout(debounceRef.current);
            sessionTokenRef.current = null;
            setSuggestions([]);
            setLoading(false);
            window.localStorage.setItem(CITY_KEY, String(i));
          }}
          className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          {CITIES.map((c, i) => (
            <option key={c.name} value={i}>{c.name}</option>
          ))}
        </select>
        <AvailabilityCount area={CITIES[cityIdx].name} />
      </div>
      <div className="relative">
        <Label>{t("request.storeName")}</Label>
        <Input
          ref={inputRef}
          value={storeName}
          onChange={(e) => {
            const v = e.target.value;
            onChange({ storeName: v, storeAddress });
            setOpen(true);
            scheduleSearch(v);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder={i18n.language === "en" ? `e.g. ${CITIES[cityIdx].exampleEn}` : `例：${CITIES[cityIdx].example}`}
          required
          minLength={1}
          maxLength={120}
          autoComplete="off"
          aria-label={t("request.storeName")}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (debounceRef.current) clearTimeout(debounceRef.current);
              fetchSuggestions(storeName, ++searchVersion.current, true);
            }
          }}
        />
        <Button type="button" variant="outline" size="sm" className="mt-2" disabled={loading || storeName.trim().length < 2} onClick={() => {
          if (debounceRef.current) clearTimeout(debounceRef.current);
          fetchSuggestions(storeName, ++searchVersion.current, true);
        }}><Search className="size-4" />検索</Button>
        {open && (suggestions.length > 0 || loading) && (
          <div className="absolute left-0 right-0 z-20 mt-1 max-h-64 overflow-auto rounded-md border border-border bg-popover shadow-md">
            {loading && <div className="px-3 py-2 text-xs text-muted-foreground">...</div>}
            {suggestions.map((s) => (
              <Button
                key={s.placeId}
                type="button"
                variant="ghost"
                className="h-auto w-full justify-start whitespace-normal px-3 py-2 text-left text-sm"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => selectPlace(s.placeId, s.text)}
              >
                {s.text}
              </Button>
            ))}
          </div>
        )}
      </div>

      <div>
        <Label>{t("request.storeAddress")}</Label>
        <Input
          value={storeAddress}
          onChange={(e) => onChange({ storeName, storeAddress: e.target.value })}
          maxLength={200}
          placeholder={i18n.language === "en" ? "Auto-filled when you select a store" : "店舗を選択すると自動入力されます"}
        />
      </div>

      <div
        ref={mapDivRef}
        className="w-full h-64 rounded-md overflow-hidden border border-border bg-muted"
      />
      {error && <p className="text-xs text-destructive">{error}</p>}


    </div>
  );
}
