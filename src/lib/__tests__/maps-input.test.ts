import { describe, expect, it } from "vitest";
import { mapsAutocompleteInput, mapsDetailsInput, mapsSearchInput } from "../maps-input";

const input = { input: "一蘭", center: { lat: 33.5904, lng: 130.4017 }, sessionToken: "d54bce33-4c8c-4ff3-b190-3206ad01d066" };
describe("bounded Maps inputs", () => {
  it("accepts a search in Fukuoka", () => expect(mapsAutocompleteInput.parse(input).center.lat).toBe(33.5904));
  it("rejects invalid and non-finite coordinates", () => {
    expect(mapsSearchInput.safeParse({ ...input, center: { lat: NaN, lng: 130 } }).success).toBe(false);
    expect(mapsSearchInput.safeParse({ ...input, center: { lat: 91, lng: 130 } }).success).toBe(false);
  });
  it("bounds search text to 120 characters", () => expect(mapsSearchInput.safeParse({ ...input, input: "a".repeat(121) }).success).toBe(false));
  it("requires a UUID session", () => expect(mapsAutocompleteInput.safeParse({ ...input, sessionToken: "invalid" }).success).toBe(false));
  it("prevents arbitrary place paths", () => expect(mapsDetailsInput.safeParse({ placeId: "../../other", sessionToken: input.sessionToken }).success).toBe(false));
});