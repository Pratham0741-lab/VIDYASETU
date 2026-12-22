// GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here.
// A day, with or without a time. The first part keeps application numbers and references out.
const STORED_DATE = /(?<![\w-])(\d{4}-\d{2}-\d{2})(T[\d:.]+Z)?(?![\w-])/g;

/** Stored messages carry computer dates (2026-12-24, 2026-12-16T09:03:59.920Z); `date` words them like the rest of the portal. */
export const plainDates = (text: string, date: (iso: string) => string) =>
  // Without a time the day is meant as written, so it is read as local midnight.
  text.replace(STORED_DATE, (whole, day: string, time?: string) => date(time ? whole : `${day}T00:00:00`));
