/**
 * Sun position and Vancouver local time.
 *
 * Lighting is driven by the real solar elevation over Vancouver, so sunrise,
 * sunset and the length of golden hour change with the seasons automatically.
 * Vancouver time comes from the device's time-zone data, checked against a
 * built-in copy of B.C.'s rule (permanent UTC-7 since March 2026) so that a
 * device with outdated data still shows the right time and light.
 */

export const VANCOUVER = { lat: 49.2827, lon: -123.1207, tz: "America/Vancouver" };

const RAD = Math.PI / 180;

export interface SunPosition {
  /** Degrees above the horizon (negative below). */
  elevation: number;
  /** True between solar midnight and solar noon. */
  rising: boolean;
}

/** Low-precision solar position (accurate to well under a degree, plenty for lighting). */
export function sunPosition(date: Date, lat = VANCOUVER.lat, lon = VANCOUVER.lon): SunPosition {
  const d = date.getTime() / 86400000 + 2440587.5 - 2451545.0; // days since J2000
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = 18.697374558 + 24.06570982441908 * d; // hours
  let ha = (gmst * 15 + lon - ra) % 360; // hour angle, degrees
  if (ha > 180) ha -= 360;
  if (ha < -180) ha += 360;
  const latR = lat * RAD;
  const elev = Math.asin(
    Math.sin(latR) * Math.sin(dec) + Math.cos(latR) * Math.cos(dec) * Math.cos(ha * RAD),
  );
  return { elevation: elev / RAD, rising: ha < 0 };
}

/**
 * British Columbia stopped changing its clocks in 2026: after the spring
 * change on 8 March 2026 (02:00 PST = 10:00 UTC) it stays on UTC-7 all year.
 * Devices with up-to-date time-zone data know this; older phones, browsers
 * or operating systems may still apply the old rule and show Vancouver one
 * hour behind in winter. To keep the room's clock and lighting the same on
 * every device, we carry the rule ourselves and use it whenever the device's
 * data shows the old behaviour for a date after the change.
 */
export const BC_PERMANENT_UTC7_FROM = Date.UTC(2026, 2, 8, 10, 0);

/** Second Sunday of March / first Sunday of November (US/Canada DST rule, 2007+). */
function nthSundayUTC(y: number, month: number, n: number): number {
  const first = new Date(Date.UTC(y, month, 1)).getUTCDay();
  return 1 + ((7 - first) % 7) + (n - 1) * 7;
}

/** Vancouver's UTC offset from our built-in rule (minutes). */
export function builtInVancouverOffset(date: Date): number {
  const t = date.getTime();
  if (t >= BC_PERMANENT_UTC7_FROM) return -420;
  const y = date.getUTCFullYear();
  const start = Date.UTC(y, 2, nthSundayUTC(y, 2, 2), 10); // 02:00 PST
  const end = Date.UTC(y, 10, nthSundayUTC(y, 10, 1), 9); // 02:00 PDT
  return t >= start && t < end ? -420 : -480;
}

/** Offset reported by the device's own time-zone data, or null if unavailable. */
export function deviceVancouverOffset(date: Date): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: VANCOUVER.tz,
      timeZoneName: "shortOffset",
    }).formatToParts(date);
    const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "";
    const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name);
    if (!m) return null;
    const sign = m[1] === "-" ? -1 : 1;
    return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
  } catch {
    return null;
  }
}

export type TzSource = "device" | "built-in";
let deviceOffset: (d: Date) => number | null = deviceVancouverOffset;
/** For tests: simulate a device with different (e.g. outdated) time-zone data. */
export function _setDeviceOffsetForTests(fn: ((d: Date) => number | null) | null) {
  deviceOffset = fn ?? deviceVancouverOffset;
}

/**
 * The offset we actually use. The device's data wins, except when it is
 * missing or clearly outdated (it applies the old winter offset after B.C.'s
 * change), in which case the built-in rule is used.
 */
export function resolveVancouverOffset(date: Date): { offset: number; source: TzSource; stale: boolean } {
  const dev = deviceOffset(date);
  const built = builtInVancouverOffset(date);
  if (dev == null) return { offset: built, source: "built-in", stale: false };
  if (date.getTime() >= BC_PERMANENT_UTC7_FROM && dev === -480 && built === -420) {
    return { offset: built, source: "built-in", stale: true };
  }
  return { offset: dev, source: "device", stale: false };
}

/** Offset of Vancouver from UTC, in minutes, at a given instant (-420 since March 2026). */
export function vancouverOffsetMinutes(date: Date): number {
  return resolveVancouverOffset(date).offset;
}

/** Wall-clock fields in Vancouver, derived from UTC + resolved offset (not the device zone). */
function wall(date: Date) {
  const w = new Date(date.getTime() + vancouverOffsetMinutes(date) * 60000);
  return { y: w.getUTCFullYear(), m: w.getUTCMonth() + 1, d: w.getUTCDate(), h: w.getUTCHours(), min: w.getUTCMinutes() };
}

/** Calendar date (y, m 1-12, d) in Vancouver for an instant. */
export function vancouverDate(date: Date): { y: number; m: number; d: number } {
  const { y, m, d } = wall(date);
  return { y, m, d };
}

/** Minutes since local midnight in Vancouver. */
export function vancouverMinutes(date: Date): number {
  const { h, min } = wall(date);
  return h * 60 + min;
}

/** The instant at which it is `minutes` past midnight in Vancouver on the same Vancouver day as `ref`. */
export function vancouverTimeOnDay(ref: Date, minutes: number): Date {
  const { y, m, d } = vancouverDate(ref);
  const guess = Date.UTC(y, m - 1, d, 0, minutes) - vancouverOffsetMinutes(ref) * 60000;
  // Re-check the offset at the guessed instant (handles clock-change days).
  const off = vancouverOffsetMinutes(new Date(guess));
  return new Date(Date.UTC(y, m - 1, d, 0, minutes) - off * 60000);
}

/** "1:24 PM" in Vancouver time. */
export function formatVancouverTime(date: Date): string {
  const { h, min } = wall(date);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(min).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Sunrise and sunset (sun's upper limb at the horizon) for the Vancouver day containing `ref`. */
export function sunTimes(ref: Date): { sunrise: Date | null; sunset: Date | null } {
  const start = vancouverTimeOnDay(ref, 0).getTime();
  let sunrise: Date | null = null;
  let sunset: Date | null = null;
  let prev = sunPosition(new Date(start)).elevation;
  for (let t = start + 60000; t <= start + 86400000; t += 60000) {
    const e = sunPosition(new Date(t)).elevation;
    if (prev < -0.833 && e >= -0.833 && !sunrise) sunrise = new Date(t);
    if (prev >= -0.833 && e < -0.833 && !sunset) sunset = new Date(t);
    prev = e;
  }
  return { sunrise, sunset };
}
