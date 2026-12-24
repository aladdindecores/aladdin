/** Aladdin's public contact details and support hours. The inbox and the number must stay monitored. */
export const SUPPORT_EMAIL = "info@aladdindecore.com";
export const SUPPORT_PHONE = "01037113314";
export const SUPPORT_PHONE_E164 = "+201037113314";
export const whatsappHref = (message: string) => `https://wa.me/${SUPPORT_PHONE_E164.slice(1)}?text=${encodeURIComponent(message)}`;

/** Saturday to Thursday, 08:00 to 23:00, Cairo time. */
export const SUPPORT_HOURS = { opens: 8, closes: 23, closedDay: "Fri" } as const;

export type SupportStatus = "open" | "today" | "tomorrow" | "saturday";

/** Whether support answers now, else when it is back. */
export function supportStatus(now: Date): SupportStatus {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(now);
  const day = parts.find((p) => p.type === "weekday")?.value;
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  if (day === SUPPORT_HOURS.closedDay) return "tomorrow";
  if (hour < SUPPORT_HOURS.opens) return "today";
  if (hour < SUPPORT_HOURS.closes) return "open";
  return day === "Thu" ? "saturday" : "tomorrow";
}
