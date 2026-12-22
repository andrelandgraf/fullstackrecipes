// Days are plain "2026-12-31" strings. They are formatted in one fixed locale
// and time zone, so the server and the browser render the same text.
const format = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export const formatDay = (day: string) =>
  format.format(new Date(`${day}T00:00:00Z`));

export const isPast = (day: string) =>
  day < new Date().toISOString().slice(0, 10);
