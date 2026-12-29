/** Five-field cron expressions, evaluated in an IANA time zone. */
const MINUTE = 60_000;
const DAY = 86_400_000;
/** 29 February can be eight years away around 2100. */
const MAX_DAYS = 366 * 9;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

interface Field { values: ReadonlySet<number>; any: boolean }
export interface Cron { minutes: readonly number[]; /** Every hour, or a step of it. */ anyHour: boolean; dayOfMonth: Field; month: Field; dayOfWeek: Field }

function parseField(text: string, min: number, max: number, names: readonly string[] = []): Field | null {
  const number = (value: string) => {
    const name = names.indexOf(value.toLowerCase());
    if (name >= 0) return name + min;
    return /^\d{1,2}$/.test(value) && Number(value) >= min && Number(value) <= max ? Number(value) : null;
  };
  const values = new Set<number>();
  for (const part of text.split(",")) {
    const match = /^(\*|[a-z\d]+(?:-[a-z\d]+)?)(?:\/(\d{1,2}))?$/i.exec(part);
    if (!match) return null;
    const step = match[2] === undefined ? 1 : Number(match[2]);
    if (step < 1) return null;
    const [from, to] = match[1].split("-");
    const start = from === "*" ? min : number(from);
    // "5/10" starts at 5 and goes on to the end of the range.
    const end = from === "*" ? max : to !== undefined ? number(to) : match[2] === undefined ? start : max;
    if (start === null || end === null || start > end) return null;
    for (let value = start; value <= end; value += step) values.add(value);
  }
  return { values, any: text.startsWith("*") };
}

export function parseCron(expression: string): Cron | null {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const minute = parseField(fields[0], 0, 59);
  const hour = parseField(fields[1], 0, 23);
  const dayOfMonth = parseField(fields[2], 1, 31);
  const month = parseField(fields[3], 1, 12, MONTHS);
  const dayOfWeek = parseField(fields[4], 0, 7, WEEKDAYS);
  if (!minute || !hour || !dayOfMonth || !month || !dayOfWeek) return null;
  const sorted = (field: Field) => [...field.values].sort((a, b) => a - b);
  return {
    minutes: sorted(hour).flatMap(h => sorted(minute).map(m => h * 60 + m)), anyHour: hour.any, dayOfMonth, month,
    // Sunday is 0 and 7.
    dayOfWeek: { ...dayOfWeek, values: new Set([...dayOfWeek.values].map(day => day % 7)) },
  };
}

export function isTimezone(value: string): boolean {
  try { new Intl.DateTimeFormat("en-US", { timeZone: value }); return value !== ""; }
  catch { return false; }
}

function offsetReader(timeZone: string) {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
  });
  return (time: number) => {
    const part = Object.fromEntries(format.formatToParts(time).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute) - Math.floor(time / MINUTE) * MINUTE;
  };
}

/** As in other crons, two restricted day fields mean "either of them". */
function matchesDay(cron: Cron, day: number) {
  const date = new Date(day);
  if (!cron.month.values.has(date.getUTCMonth() + 1)) return false;
  const month = cron.dayOfMonth.values.has(date.getUTCDate());
  const week = cron.dayOfWeek.values.has(date.getUTCDay());
  return cron.dayOfMonth.any || cron.dayOfWeek.any ? month && week : month || week;
}

/**
 * The first run after a moment, or null when the expression never matches, such as on 30 February.
 * When clocks change, a fixed time runs exactly once: a skipped one right after the gap, a repeated one
 * the first time. An expression for every hour follows the real time instead.
 */
export function nextRun(expression: string, timeZone: string, after: Date): Date | null {
  const cron = parseCron(expression);
  if (!cron || !isTimezone(timeZone)) return null;
  const offsetAt = offsetReader(timeZone);
  const from = after.getTime();
  const firstDay = Math.floor((from + offsetAt(from)) / DAY) * DAY;
  for (let day = firstDay; day < firstDay + MAX_DAYS * DAY; day += DAY) {
    if (!matchesDay(cron, day)) continue;
    const before = offsetAt(day - DAY);
    const later = offsetAt(day + 2 * DAY);
    let first = Infinity;
    for (const minute of cron.minutes) {
      const local = day + minute * MINUTE;
      let times = [local - before];
      if (before !== later) {
        const [early, late] = [local - before, local - later];
        const [isEarly, isLate] = [offsetAt(early) === before, offsetAt(late) === later];
        if (isEarly && isLate) times = cron.anyHour ? [early, late] : [Math.min(early, late)];
        else if (isLate) times = [late];
        else if (!isEarly) times = cron.anyHour ? [] : [early];
      }
      for (const time of times) if (time > from && time < first) first = time;
      if (first < Infinity && before === later) break;
    }
    if (first < Infinity) return new Date(first);
  }
  return null;
}

export function nextRuns(expression: string, timeZone: string, after: Date, count: number): Date[] {
  const runs: Date[] = [];
  for (let last = after; runs.length < count;) {
    const next = nextRun(expression, timeZone, last);
    if (!next) break;
    runs.push(last = next);
  }
  return runs;
}
