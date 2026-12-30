import { describe, expect, it } from "vitest";
import { isPublishedNewsDate } from "@/lib/site/news";

describe("Filtre des actualités futures (NET-17 / Q4)", () => {
  const now = new Date("2026-12-29T08:00:00Z");

  it("accepte un article d'hier", () => {
    expect(isPublishedNewsDate("2026-12-28", now)).toBe(true);
  });

  it("accepte un article du jour même", () => {
    expect(isPublishedNewsDate("2026-12-29", now)).toBe(true);
  });

  it("masque un article daté de demain ou plus tard", () => {
    expect(isPublishedNewsDate("2026-12-30", now)).toBe(false);
    expect(isPublishedNewsDate("2027-01-02", now)).toBe(false);
    expect(isPublishedNewsDate("2027-01-15", now)).toBe(false);
  });
});
