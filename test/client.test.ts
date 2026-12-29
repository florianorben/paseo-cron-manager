import { test } from "node:test";
import assert from "node:assert/strict";
import { changeKind, describeCron, parseTime, toExpression, toPlan } from "../client/cadence";
import { de, en } from "../client/locales";
import { translate } from "../client/translate";
import { ERRORS } from "../shared/contracts";
import { describeError } from "../shared/texts";

test("the form understands its own expressions and keeps all others as they are", () => {
  for (const [expression, kind] of [["*/15 * * * *", "minutes"], ["0 * * * *", "hours"], ["30 */6 * * *", "hours"], ["5 9 * * *", "daily"], ["0 9 * * 1,3,5", "weekly"], ["0 9 31 * *", "monthly"],
    ["*/7 * * * *", "custom"], ["0 9 1 * 1", "custom"], ["0 9 1 1 *", "custom"], ["0 9,17 * * *", "custom"], ["0 99 * * *", "custom"]] as const) {
    assert.equal(toPlan(expression).kind, kind, expression);
    assert.equal(toExpression(toPlan(expression)), expression);
  }
  assert.deepEqual(toPlan("0 9 * * 1-5"), { kind: "weekly", days: [1, 2, 3, 4, 5], time: "09:00" });
});

test("an incomplete schedule has no expression", () => {
  assert.equal(toExpression({ kind: "daily", time: "25:00" }), null);
  assert.equal(toExpression({ kind: "weekly", days: [], time: "09:00" }), null);
  assert.equal(toExpression({ kind: "monthly", day: 32, time: "09:00" }), null);
  assert.deepEqual([parseTime("9"), parseTime("7.05"), parseTime("7:5")], [{ hour: 9, minute: 0 }, { hour: 7, minute: 5 }, null]);
  assert.deepEqual(changeKind({ kind: "daily", time: "07:30" }, "monthly"), { kind: "monthly", day: 1, time: "07:30" });
});

test("describes schedules in both languages", () => {
  const say = (expression: string, language: "en" | "de") => describeCron(expression, (key, params) => translate(language, key, params), language);
  assert.equal(say("0 9 * * 1-5", "de"), "Werktags um 09:00");
  assert.equal(say("0 9 * * 0,6", "de"), "Sa, So um 09:00");
  assert.equal(say("0 */2 * * *", "en"), "Every 2 h");
  assert.equal(say("5 * * * *", "en"), "Hourly at :05");
  assert.equal(say("1 2 3 4 5", "en"), "1 2 3 4 5");
});

test("both languages use the same placeholders, and every error has a text", () => {
  const names = (value: string) => [...value.matchAll(/\{\{(\w+)\}\}/g)].map(match => match[1]).sort();
  for (const key of Object.keys(en) as (keyof typeof en)[]) assert.deepEqual(names(de[key]), names(en[key]), key);
  for (const code of ERRORS) for (const locale of ["en", "de"] as const) assert.notEqual(describeError(locale, new Error(`RPC failed: ${code}`)), `RPC failed: ${code}`);
});
