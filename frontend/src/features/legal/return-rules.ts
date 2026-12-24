import type { Locale } from "@/lib/i18n/locales";
import { RETURN_WINDOWS } from "./refund-content";

/** The tape is a little longer than the longest window, so its end is reachable. */
export const TAPE_DAYS = 35;

export const localNumber = (value: number, locale: Locale) => new Intl.NumberFormat(locale === "en" ? "en" : "ar-EG").format(value);

function daysLabel(days: number, locale: Locale): string {
  if (locale === "en") return days === 1 ? "1 day" : `${days} days`;
  if (days === 1) return "يوم واحد";
  if (days === 2) return "يومان";
  return `${localNumber(days, locale)} ${days <= 10 ? "أيام" : "يومًا"}`;
}

/** "Delivered yesterday", from whole days since delivery. */
export function deliveredLabel(days: number, locale: Locale): string {
  if (locale === "en") return days === 0 ? "Delivered today" : days === 1 ? "Delivered yesterday" : `Delivered ${days} days ago`;
  if (days === 0) return "استلمته اليوم";
  if (days === 1) return "استلمته أمس";
  return days === 2 ? "استلمته منذ يومين" : `استلمته منذ ${daysLabel(days, locale)}`;
}

export type ReturnRight = keyof typeof RETURN_WINDOWS;

/** Whether a right is still open `days` after delivery, and how it reads. The last day of a window still counts. */
export function returnVerdict(right: ReturnRight, days: number, locale: Locale): { open: boolean; label: string } {
  const left = RETURN_WINDOWS[right] - days;
  if (left < 0) return { open: false, label: locale === "en" ? "Ended" : "انتهت المدة" };
  if (left === 0) return { open: true, label: locale === "en" ? "Open, today is the last day" : "متاح، واليوم آخر يوم" };
  return { open: true, label: locale === "en" ? `Open, ${daysLabel(left, locale)} left` : `متاح، باقٍ ${daysLabel(left, locale)}` };
}
