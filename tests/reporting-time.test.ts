import { expect, it } from "vitest";
import { getReportingMonthStart } from "../src/util/reporting-time.js";

it.each([
  [0, "2025-12-31T23:00:00.000Z"],
  [2, "2026-02-28T23:00:00.000Z"],
  [3, "2026-03-31T22:00:00.000Z"],
  [9, "2026-09-30T22:00:00.000Z"],
  [10, "2026-10-31T23:00:00.000Z"],
] as const)(
  "starts reporting month %s at Amsterdam midnight across DST changes",
  (month, expected) => {
    expect(getReportingMonthStart(2026, month).toISOString()).toBe(expected);
  },
);
