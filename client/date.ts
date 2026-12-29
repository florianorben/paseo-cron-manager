/** Only the time for today, otherwise the day as well, and the year when it is another one. */
export function formatDate(value: string, locale: string, now = new Date(), timeZone?: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const day = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone });
  const [then, today] = [day.format(date), day.format(now)];
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit", minute: "2-digit", timeZone,
    ...(then === today ? {} : { day: "numeric", month: "short" }), ...(then.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
  }).format(date);
}
