import { test } from "node:test";
import assert from "node:assert/strict";
import { nextRun, nextRuns, parseCron } from "../shared/cron";

const next = (expression: string, after: string, zone = "UTC") => nextRun(expression, zone, new Date(after))?.toISOString() ?? null;
const several = (expression: string, after: string, count: number, zone = "Europe/Berlin") => nextRuns(expression, zone, new Date(after), count).map(date => date.toISOString().slice(0, 16));

test("finds the next time, always after the given one", () => {
  assert.equal(next("0 9 * * *", "2026-01-01T08:59:59Z"), "2026-01-01T09:00:00.000Z");
  assert.equal(next("0 9 * * *", "2026-01-01T09:00:00Z"), "2026-01-02T09:00:00.000Z");
  assert.equal(next("*/15 * * * *", "2026-01-01T09:01:00Z"), "2026-01-01T09:15:00.000Z");
  assert.equal(next("5/20 * * * *", "2026-01-01T09:06:00Z"), "2026-01-01T09:25:00.000Z");
  assert.equal(next("0 9 * * mon-fri", "2026-01-02T10:00:00Z"), "2026-01-05T09:00:00.000Z");
  assert.equal(next("0 0 * * 7", "2026-01-01T00:00:00Z"), "2026-01-04T00:00:00.000Z");
  assert.equal(next("0 0 29 feb *", "2096-03-01T00:00:00Z"), "2104-02-29T00:00:00.000Z");
});

test("two restricted day fields mean either of them", () => {
  assert.deepEqual(several("0 0 13 * 5", "2026-02-01T00:00:00Z", 3, "UTC"), ["2026-02-06T00:00", "2026-02-13T00:00", "2026-02-20T00:00"]);
});

test("uses the time zone, also across the date line", () => {
  assert.equal(next("0 9 * * *", "2026-01-01T00:00:00Z", "Europe/Berlin"), "2026-01-01T08:00:00.000Z");
  assert.equal(next("0 9 * * *", "2026-07-01T00:00:00Z", "Europe/Berlin"), "2026-07-01T07:00:00.000Z");
  assert.equal(next("30 0 1 * *", "2025-12-31T09:00:00Z", "Pacific/Kiritimati"), "2025-12-31T10:30:00.000Z");
  assert.equal(next("0 23 31 12 *", "2026-01-01T04:30:00Z", "America/New_York"), "2027-01-01T04:00:00.000Z");
});

test("a fixed time runs once when clocks change", () => {
  // Berlin skips 02:00–03:00 on 29 March and repeats it on 25 October 2026.
  assert.deepEqual(several("30 2 * * *", "2026-03-28T00:00:00Z", 3), ["2026-03-28T01:30", "2026-03-29T01:30", "2026-03-30T00:30"]);
  assert.deepEqual(several("30 2 * * *", "2026-10-24T12:00:00Z", 2), ["2026-10-25T00:30", "2026-10-26T01:30"]);
  assert.equal(next("30 2 * * *", "2026-10-25T00:45:00Z", "Europe/Berlin"), "2026-10-26T01:30:00.000Z");
});

test("a schedule for every hour follows the real time when clocks change", () => {
  assert.deepEqual(several("0 * * * *", "2026-03-29T00:00:00Z", 2), ["2026-03-29T01:00", "2026-03-29T02:00"]);
  assert.deepEqual(several("30 * * * *", "2026-10-24T23:40:00Z", 3), ["2026-10-25T00:30", "2026-10-25T01:30", "2026-10-25T02:30"]);
});

test("rejects what is not valid or never matches", () => {
  for (const expression of ["", "* * * *", "* * * * * *", "60 * * * *", "* 24 * * *", "* * 0 * *", "* * * 13 *", "* * * * 8", "5-1 * * * *", "*/0 * * * *", "a * * * *", "1,,2 * * * *"]) assert.equal(parseCron(expression), null, expression);
  assert.equal(next("0 0 30 2 *", "2026-01-01T00:00:00Z"), null);
  assert.equal(next("0 0 * * *", "2026-01-01T00:00:00Z", "Mars/Base"), null);
});
