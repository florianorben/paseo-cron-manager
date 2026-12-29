import { parseCron } from "../shared/cron";

/** The schedules the form has fields for. Everything else is edited as an expression. */
export type Plan =
  | { kind: "minutes"; every: number }
  | { kind: "hours"; every: number; minute: number }
  | { kind: "daily"; time: string }
  | { kind: "weekly"; days: number[]; time: string }
  | { kind: "monthly"; day: number; time: string }
  | { kind: "custom"; expression: string };
export type PlanKind = Plan["kind"];

/** Only steps that divide the hour or the day come at even distances. */
export const MINUTE_STEPS = [5, 10, 15, 20, 30];
export const HOUR_STEPS = [1, 2, 3, 4, 6, 8, 12];

const clock = (hour: string, minute: string) => `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;

export function toPlan(expression: string): Plan {
  const text = expression.trim().replace(/\s+/g, " ");
  const custom: Plan = { kind: "custom", expression: text };
  if (!parseCron(text)) return custom;
  const minutes = /^\*\/(\d+) \* \* \* \*$/.exec(text);
  if (minutes && MINUTE_STEPS.includes(Number(minutes[1]))) return { kind: "minutes", every: Number(minutes[1]) };
  const hours = /^(\d+) \*(?:\/(\d+))? \* \* \*$/.exec(text);
  if (hours && HOUR_STEPS.includes(Number(hours[2] ?? 1))) return { kind: "hours", every: Number(hours[2] ?? 1), minute: Number(hours[1]) };
  const at = /^(\d+) (\d+) (\*|\d+) \* (\*|[\d,-]+)$/.exec(text);
  if (!at) return custom;
  const time = clock(at[2], at[1]);
  if (at[3] === "*") return at[4] === "*" ? { kind: "daily", time } : { kind: "weekly", days: [...parseCron(text)!.dayOfWeek.values].sort((a, b) => a - b), time };
  return at[4] === "*" ? { kind: "monthly", day: Number(at[3]), time } : custom;
}

/** Accepts 9:00, 09:00 and 9. */
export function parseTime(value: string): { hour: number; minute: number } | null {
  const match = /^(\d{1,2})(?:[:.](\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const [hour, minute] = [Number(match[1]), Number(match[2] ?? 0)];
  return hour < 24 && minute < 60 ? { hour, minute } : null;
}

/** Null while a field is incomplete. */
export function toExpression(plan: Plan): string | null {
  if (plan.kind === "custom") return plan.expression.trim() || null;
  if (plan.kind === "minutes") return `*/${plan.every} * * * *`;
  if (plan.kind === "hours") return `${plan.minute} ${plan.every === 1 ? "*" : `*/${plan.every}`} * * *`;
  const time = parseTime(plan.time);
  if (!time) return null;
  const at = `${time.minute} ${time.hour}`;
  if (plan.kind === "daily") return `${at} * * *`;
  if (plan.kind === "weekly") return plan.days.length ? `${at} * * ${[...plan.days].sort((a, b) => a - b).join(",")}` : null;
  return plan.day >= 1 && plan.day <= 31 ? `${at} ${plan.day} * *` : null;
}

/** Keeps the time when the kind of schedule changes. */
export function changeKind(plan: Plan, kind: PlanKind): Plan {
  const time = "time" in plan ? plan.time : "09:00";
  switch (kind) {
    case "minutes": return { kind, every: 15 };
    case "hours": return { kind, every: 1, minute: 0 };
    case "daily": return { kind, time };
    case "weekly": return { kind, days: [1, 2, 3, 4, 5], time };
    case "monthly": return { kind, day: 1, time };
    case "custom": return { kind, expression: toExpression(plan) ?? "0 9 * * *" };
  }
}

/** Monday first, except where the week starts on Sunday. 4 January 1970 was a Sunday. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];
export const dayName = (day: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(1970, 0, 4 + day)));

type Translate = (key: "everyMinutes" | "everyHours" | "hourly" | "hourlyAt" | "dailyAt" | "weekdaysAt" | "weeklyAt" | "monthlyAt", params: Record<string, string | number>) => string;
export function describeCron(expression: string, t: Translate, locale: string): string {
  const plan = toPlan(expression);
  const at = "time" in plan ? plan.time : "";
  switch (plan.kind) {
    case "minutes": return t("everyMinutes", { count: plan.every });
    case "hours": return plan.every > 1 ? t("everyHours", { count: plan.every }) : plan.minute ? t("hourlyAt", { minute: String(plan.minute).padStart(2, "0") }) : t("hourly", {});
    case "daily": return t("dailyAt", { time: at });
    case "weekly": return plan.days.join() === "1,2,3,4,5" ? t("weekdaysAt", { time: at })
      : t("weeklyAt", { days: WEEK.filter(day => plan.days.includes(day)).map(day => dayName(day, locale)).join(", "), time: at });
    case "monthly": return t("monthlyAt", { day: plan.day, time: at });
    case "custom": return plan.expression;
  }
}
