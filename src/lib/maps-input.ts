import { z } from "zod";

export const mapsCenter = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});
export const mapsSearchInput = z.object({
  input: z.string().trim().min(2).max(120),
  center: mapsCenter,
  language: z.enum(["ja", "en", "ko", "zh-TW"]).default("ja"),
});
export const mapsAutocompleteInput = mapsSearchInput.extend({ sessionToken: z.string().uuid() });
export const mapsDetailsInput = z.object({
  placeId: z.string().min(1).max(255).regex(/^[a-zA-Z0-9_-]+$/),
  sessionToken: z.string().uuid(),
  language: z.enum(["ja", "en", "ko", "zh-TW"]).default("ja"),
});