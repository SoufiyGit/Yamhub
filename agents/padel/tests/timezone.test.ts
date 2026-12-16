// B.C. time-zone fallback: devices with outdated tz data must still show Vancouver time correctly.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  _setDeviceOffsetForTests,
  builtInVancouverOffset,
  formatVancouverTime,
  resolveVancouverOffset,
  vancouverMinutes,
  vancouverTimeOnDay,
} from "../lib/vancouver-time.ts";

/** A device still using the pre-2026 rule (PST in winter, PDT in summer). */
const oldRule = (d: Date) => {
  const y = d.getUTCFullYear();
  const sun = (m: number, n: number) => 1 + ((7 - new Date(Date.UTC(y, m, 1)).getUTCDay()) % 7) + (n - 1) * 7;
  const t = d.getTime();
  return t >= Date.UTC(y, 2, sun(2, 2), 10) && t < Date.UTC(y, 10, sun(10, 1), 9) ? -420 : -480;
};

test("built-in rule: PST/PDT before March 2026, UTC-7 all year after", () => {
  assert.equal(builtInVancouverOffset(new Date("2025-01-10T20:00Z")), -480);
  assert.equal(builtInVancouverOffset(new Date("2025-07-10T20:00Z")), -420);
  assert.equal(builtInVancouverOffset(new Date("2025-11-02T08:59Z")), -420);
  assert.equal(builtInVancouverOffset(new Date("2025-11-02T09:00Z")), -480);
  assert.equal(builtInVancouverOffset(new Date("2026-03-08T09:59Z")), -480);
  assert.equal(builtInVancouverOffset(new Date("2026-03-08T10:00Z")), -420);
  assert.equal(builtInVancouverOffset(new Date("2026-12-14T20:00Z")), -420);
  assert.equal(builtInVancouverOffset(new Date("2027-01-20T20:00Z")), -420);
});

test("this machine's tz data is current and is used as-is", () => {
  const r = resolveVancouverOffset(new Date("2026-12-14T20:00Z"));
  assert.deepEqual(r, { offset: -420, source: "device", stale: false });
});

test("outdated device data is detected and corrected for dates after the change", () => {
  _setDeviceOffsetForTests(oldRule);
  try {
    const winter = new Date("2026-12-14T20:24Z");
    assert.deepEqual(resolveVancouverOffset(winter), { offset: -420, source: "built-in", stale: true });
    assert.equal(formatVancouverTime(winter), "1:24 PM");
    assert.equal(vancouverMinutes(winter), 13 * 60 + 24);
    // Before the change the old rule is correct and is trusted.
    assert.deepEqual(resolveVancouverOffset(new Date("2025-12-14T20:00Z")), { offset: -480, source: "device", stale: false });
    // Preview: 7:00 AM on the same Vancouver day.
    assert.equal(vancouverTimeOnDay(winter, 7 * 60).toISOString(), "2026-12-14T14:00:00.000Z");
  } finally {
    _setDeviceOffsetForTests(null);
  }
});

test("a device with no Vancouver zone at all falls back to the built-in rule", () => {
  _setDeviceOffsetForTests(() => null);
  try {
    assert.deepEqual(resolveVancouverOffset(new Date("2026-12-14T20:00Z")), { offset: -420, source: "built-in", stale: false });
    assert.equal(formatVancouverTime(new Date("2026-12-15T07:05Z")), "12:05 AM");
  } finally {
    _setDeviceOffsetForTests(null);
  }
});
