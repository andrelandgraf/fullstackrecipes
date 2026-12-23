import { expect, it } from "vitest";

import { dayOf } from "../lib/day";

it("takes the day from the user's time zone", () => {
  const instant = new Date("2026-12-23T20:00:00Z");
  process.env.TZ = "Pacific/Kiritimati"; // UTC+14
  expect(dayOf(instant)).toBe("2026-12-24");
  process.env.TZ = "America/Los_Angeles"; // UTC-8
  expect(dayOf(new Date("2026-12-24T03:00:00Z"))).toBe("2026-12-23");
});
