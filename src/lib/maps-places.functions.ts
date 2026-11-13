import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { mapsAutocompleteInput, mapsDetailsInput, mapsSearchInput } from "./maps-input";

type Place = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
};

export const autocompletePlaces = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => mapsAutocompleteInput.parse(input))
  .handler(async ({ data }) => {
    const { requestPlaces } = await import("./maps-places.server");
    const result = await requestPlaces<{ suggestions?: Array<{ placePrediction?: { placeId?: string; text?: { text?: string } } }> }>(
      "places:autocomplete", "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text", {
        input: data.input, sessionToken: data.sessionToken, languageCode: data.language, regionCode: "JP",
        locationBias: { circle: { center: { latitude: data.center.lat, longitude: data.center.lng }, radius: 30000 } },
      },
    );
    return (result.suggestions ?? []).flatMap(({ placePrediction: p }) =>
      p?.placeId && p.text?.text ? [{ placeId: p.placeId, text: p.text.text }] : [],
    ).slice(0, 5);
  });

export const getPlaceDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => mapsDetailsInput.parse(input))
  .handler(async ({ data }) => {
    const { requestPlaces } = await import("./maps-places.server");
    const query = new URLSearchParams({ sessionToken: data.sessionToken, languageCode: data.language, regionCode: "JP" });
    const place = await requestPlaces<Place>(`places/${encodeURIComponent(data.placeId)}?${query}`, "id,displayName,formattedAddress,location");
    const lat = place.location?.latitude;
    const lng = place.location?.longitude;
    if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error("店舗の位置情報を取得できませんでした。");
    return { storeName: place.displayName?.text ?? "", storeAddress: place.formattedAddress ?? "", lat, lng };
  });

export const searchPlaces = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => mapsSearchInput.parse(input))
  .handler(async ({ data }) => {
    const { requestPlaces } = await import("./maps-places.server");
    const result = await requestPlaces<{ places?: Place[] }>("places:searchText", "places.id,places.displayName,places.formattedAddress", {
      textQuery: data.input, pageSize: 5, languageCode: data.language, regionCode: "JP",
      locationBias: { circle: { center: { latitude: data.center.lat, longitude: data.center.lng }, radius: 30000 } },
    });
    return (result.places ?? []).flatMap((p) => p.id ? [{ placeId: p.id, text: [p.displayName?.text, p.formattedAddress].filter(Boolean).join(" ") }] : []).slice(0, 5);
  });