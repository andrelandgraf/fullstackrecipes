import { useSyncExternalStore } from "react";

// Days are plain "2026-12-31" strings. They are formatted in one fixed locale
// and time zone, so the server and the browser render the same text.
const format = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export const formatDay = (day: string) =>
  format.format(new Date(`${day}T00:00:00Z`));

/** The day it is at that moment where the user is. */
export const dayOf = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);

// A tab that stayed open overnight shows the new day when someone returns.
function subscribe(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

/** Null while the server renders, because it doesn't know the time zone. */
export const useToday = () =>
  useSyncExternalStore(
    subscribe,
    () => dayOf(new Date()),
    () => null,
  );
