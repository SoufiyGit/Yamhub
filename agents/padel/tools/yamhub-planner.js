/* Yamhub Match Filler planner (built from agents/padel/browser.ts by npm run build:planner). Read-only: sends nothing. */
(() => {
  // agents/padel/lib/vancouver-time.ts
  var VANCOUVER = { lat: 49.2827, lon: -123.1207, tz: "America/Vancouver" };
  var RAD = Math.PI / 180;
  var BC_PERMANENT_UTC7_FROM = Date.UTC(2026, 2, 8, 10, 0);
  function nthSundayUTC(y, month, n) {
    const first = new Date(Date.UTC(y, month, 1)).getUTCDay();
    return 1 + (7 - first) % 7 + (n - 1) * 7;
  }
  function builtInVancouverOffset(date) {
    const t = date.getTime();
    if (t >= BC_PERMANENT_UTC7_FROM) return -420;
    const y = date.getUTCFullYear();
    const start = Date.UTC(y, 2, nthSundayUTC(y, 2, 2), 10);
    const end = Date.UTC(y, 10, nthSundayUTC(y, 10, 1), 9);
    return t >= start && t < end ? -420 : -480;
  }
  function deviceVancouverOffset(date) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: VANCOUVER.tz,
        timeZoneName: "shortOffset"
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
  var deviceOffset = deviceVancouverOffset;
  function resolveVancouverOffset(date) {
    const dev = deviceOffset(date);
    const built = builtInVancouverOffset(date);
    if (dev == null) return { offset: built, source: "built-in", stale: false };
    if (date.getTime() >= BC_PERMANENT_UTC7_FROM && dev === -480 && built === -420) {
      return { offset: built, source: "built-in", stale: true };
    }
    return { offset: dev, source: "device", stale: false };
  }
  function vancouverOffsetMinutes(date) {
    return resolveVancouverOffset(date).offset;
  }
  function wall(date) {
    const w2 = new Date(date.getTime() + vancouverOffsetMinutes(date) * 6e4);
    return { y: w2.getUTCFullYear(), m: w2.getUTCMonth() + 1, d: w2.getUTCDate(), h: w2.getUTCHours(), min: w2.getUTCMinutes() };
  }
  function vancouverDate(date) {
    const { y, m, d } = wall(date);
    return { y, m, d };
  }

  // agents/padel/lib/engine.ts
  var MAX_SPREAD = 0.5;
  var RATING_MIN = 1;
  var RATING_MAX = 7;
  var EPS = 1e-6;
  var round2 = (n) => Math.round(n * 100) / 100;
  var DEFAULT_SETTINGS = {
    monthlyTarget: 6e4,
    manualMonthToDate: null,
    invitesPerPlayerPerWeek: null,
    shortlistSize: 8,
    openHour: 7,
    closeHour: 23,
    defaultMatchMinutes: 90,
    activeDays: 30,
    regularVisits: 10,
    coworkLink: false
  };
  function hhmmToMinutes(t) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
    if (!m) return NaN;
    return Number(m[1]) * 60 + Number(m[2]);
  }
  function vancouverInstant(date, time) {
    const [y, m, d] = date.split("-").map(Number);
    const mins = hhmmToMinutes(time);
    const naive = Date.UTC(y, m - 1, d, 0, mins);
    const guess = naive - vancouverOffsetMinutes(new Date(naive)) * 6e4;
    return new Date(naive - vancouverOffsetMinutes(new Date(guess)) * 6e4);
  }
  function vancouverToday(now) {
    const { y, m, d } = vancouverDate(now);
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  function addDays(date, n) {
    const [y, m, d] = date.split("-").map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return t.toISOString().slice(0, 10);
  }
  function daysBetween(a, b) {
    const [y1, m1, d1] = a.split("-").map(Number);
    const [y2, m2, d2] = b.split("-").map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5);
  }
  var WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  function weekdayOf(date) {
    const [y, m, d] = date.split("-").map(Number);
    return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  }
  function timeBlockOf(start) {
    const m = hhmmToMinutes(start);
    if (m < 11 * 60) return "morning";
    if (m < 14 * 60) return "midday";
    if (m < 17 * 60) return "afternoon";
    if (m < 21 * 60) return "evening";
    return "late";
  }
  function minutesUntil(date, start, now) {
    return Math.round((vancouverInstant(date, start).getTime() - now.getTime()) / 6e4);
  }
  function effectiveRating(pbpRating, k, now) {
    const internal = k?.internalRating;
    if (internal && Number.isFinite(internal.value)) {
      if (internal.validUntil && now && new Date(internal.validUntil) < now) {
        return { value: internal.value, status: "outdated", label: `${fmtRating(internal.value)} (owner rating, outdated)` };
      }
      return { value: internal.value, status: "owner-confirmed", label: `${fmtRating(internal.value)} (owner-confirmed)` };
    }
    if (pbpRating == null || !Number.isFinite(pbpRating)) return { value: null, status: "missing", label: "No rating" };
    if (Math.abs(pbpRating - 1) < EPS) {
      return { value: pbpRating, status: "potentially-unassessed", label: "1.0 (possibly unassessed)" };
    }
    return { value: pbpRating, status: "verified", label: `${fmtRating(pbpRating)} (PlaybyPoint)` };
  }
  function fmtRating(r) {
    if (r == null || !Number.isFinite(r)) return "\u2013";
    const t = round2(r);
    return Number.isInteger(t * 10) ? t.toFixed(1) : t.toFixed(2);
  }
  function usableRating(r) {
    return r.status === "owner-confirmed" || r.status === "verified" ? r.value : null;
  }
  function compatWindow(payingRatings2, publicRange) {
    const anchors = payingRatings2.filter((r) => Number.isFinite(r));
    if (anchors.length === 0) {
      let min2 = null;
      let max2 = null;
      if (publicRange?.restricted) {
        min2 = publicRange.min;
        max2 = publicRange.max;
      }
      return { min: min2, max: max2, spread: 0, overSpread: false, unratedPlayers: 0, anchors };
    }
    const hi = Math.max(...anchors);
    const lo = Math.min(...anchors);
    const spread = round2(hi - lo);
    let min = Math.max(RATING_MIN, round2(hi - MAX_SPREAD));
    let max = Math.min(RATING_MAX, round2(lo + MAX_SPREAD));
    if (publicRange?.restricted) {
      if (publicRange.min != null) min = Math.max(min, publicRange.min);
      if (publicRange.max != null) max = Math.min(max, publicRange.max);
    }
    return { min, max, spread, overSpread: spread > MAX_SPREAD + EPS, unratedPlayers: 0, anchors };
  }
  function fitsWindow(r, w2) {
    if (w2.min != null && r < w2.min - EPS) return false;
    if (w2.max != null && r > w2.max + EPS) return false;
    return true;
  }
  function isStaff(pbpId, knowledge, name) {
    return knowledge[String(pbpId)]?.staff?.value === true || personIndex(knowledge).staff(pbpId, name);
  }
  function normName(name) {
    return String(name ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }
  function personIndex(knowledge) {
    const links = /* @__PURE__ */ new Map();
    const link = (a, b) => {
      if (!links.has(a)) links.set(a, /* @__PURE__ */ new Set([a]));
      links.get(a).add(b);
    };
    for (const k of Object.values(knowledge)) {
      for (const o of k.sameAs ?? []) {
        link(k.pbpId, Number(o));
        link(Number(o), k.pbpId);
      }
    }
    const staffIds = new Set(Object.values(knowledge).filter((k) => k.staff?.value).map((k) => k.pbpId));
    const fullName = (n) => {
      const x = normName(n);
      return x.split(" ").length >= 2 ? x : "";
    };
    const staffNames = new Set(Object.values(knowledge).filter((k) => k.staff?.value).map((k) => fullName(k.name)).filter(Boolean));
    const ids = (pbpId) => links.get(pbpId) ?? /* @__PURE__ */ new Set([pbpId]);
    return {
      ids,
      sameAny(pbpId, name, others) {
        const mine = ids(pbpId);
        const n = fullName(name);
        return others.some((o) => mine.has(o.pbpId) || ids(o.pbpId).has(pbpId) || !!n && fullName(o.name) === n);
      },
      staff(pbpId, name) {
        for (const id of ids(pbpId)) if (staffIds.has(id)) return true;
        const n = fullName(name);
        return !!n && staffNames.has(n);
      }
    };
  }
  function payingRatings(players, knowledge, now) {
    const usable = [];
    let unrated = 0;
    let staff = 0;
    for (const p of players) {
      if (isStaff(p.pbpId, knowledge, p.name)) {
        staff++;
        continue;
      }
      const r = usableRating(effectiveRating(p.rating, knowledge[String(p.pbpId)], now));
      if (r == null) unrated++;
      else usable.push(r);
    }
    return { usable, unrated, staff };
  }
  function stageOf(date, start, now) {
    const mins = minutesUntil(date, start, now);
    if (mins <= 0) return "started";
    if (mins <= 60) return "final-call";
    if (mins <= 180) return "three-hours";
    if (mins <= 360) return "six-hours";
    const today = vancouverToday(now);
    if (date === today) return "morning";
    if (date === addDays(today, 1)) return "day-before";
    return "later";
  }
  var STAGE_LABEL = {
    "day-before": "Tomorrow: start early recruiting",
    morning: "Today: morning review",
    "six-hours": "Under 6 hours: prioritize",
    "three-hours": "Under 3 hours: escalate",
    "final-call": "Final call (under 1 hour)",
    started: "Started",
    later: "Later this week"
  };
  function analyzeMatch(m, knowledge, now) {
    const pr = payingRatings(m.players, knowledge, now);
    const window = compatWindow(pr.usable, { min: m.minRating, max: m.maxRating, restricted: m.restricted });
    window.unratedPlayers = pr.unrated;
    const missing = Math.max(0, m.capacity - m.players.length);
    const minutesToStart = minutesUntil(m.date, m.start, now);
    const recentLeave = m.activity.some((a) => a.action === "left" && now.getTime() - new Date(a.time).getTime() < 24 * 36e5);
    const flags = [];
    if (window.overSpread) flags.push(`Paying players already span ${fmtRating(window.spread)} (over 0.5): management review`);
    if (pr.unrated) flags.push(`${pr.unrated} player${pr.unrated > 1 ? "s" : ""} with unassessed or missing rating`);
    if (recentLeave) flags.push("Someone left in the last 24 hours");
    if (m.status === "cancelled") flags.push("Cancelled in PlaybyPoint");
    return { match: m, missing, window, stage: stageOf(m.date, m.start, now), minutesToStart, recentLeave, staffInMatch: pr.staff, flags };
  }
  var PRIORITY_WEIGHTS = {
    stage: { "final-call": 50, "three-hours": 40, "six-hours": 30, morning: 20, "day-before": 12, later: 4, started: 0 },
    perMissing: 6,
    recentLeave: 10,
    noCandidates: 12,
    // likely needs staff or cancellation decision
    fewCandidates: 6,
    revenuePer10: 1,
    // +1 per CAD 10 of open fares
    oneMissingBonus: 8
    // easiest to complete, and avoids a comped staff spot
  };
  function prioritize(v, candidateCount) {
    const W = PRIORITY_WEIGHTS;
    if (v.missing === 0 || v.stage === "started") return { score: 0, reasons: [v.missing === 0 ? "Full" : "Already started"] };
    const reasons = [];
    let s = W.stage[v.stage];
    reasons.push(STAGE_LABEL[v.stage]);
    s += v.missing * W.perMissing;
    reasons.push(`${v.missing} spot${v.missing > 1 ? "s" : ""} open`);
    if (v.missing === 1) {
      s += W.oneMissingBonus;
      reasons.push("One away from full: likely a staff spot otherwise");
    }
    if (v.recentLeave) {
      s += W.recentLeave;
      reasons.push("A player left recently");
    }
    if (candidateCount === 0) {
      s += W.noCandidates;
      reasons.push("No compatible candidates found: may need staff or a decision");
    } else if (candidateCount < v.missing * 2) {
      s += W.fewCandidates;
      reasons.push("Few compatible candidates");
    }
    const open = (v.match.pricePerPlayer ?? 0) * v.missing;
    if (open > 0) {
      s += Math.round(open / 10) * W.revenuePer10;
      reasons.push(`CAD ${open.toFixed(0)} pre-tax still open`);
    }
    return { score: s, reasons };
  }
  function publicFitOf(r, m) {
    if (m.minRating != null && r < m.minRating - EPS) return "below-public-min";
    if (m.maxRating != null && r > m.maxRating + EPS) return "above-public-max";
    return "ok";
  }
  function shortlist(list, size) {
    const n = Math.max(1, Math.min(50, Math.round(size || 8)));
    return list.filter((c) => c.canInvite && (c.publicFit ?? "ok") === "ok").slice(0, n);
  }
  var CANDIDATE_WEIGHTS = {
    ratingCentre: 20,
    // max points for sitting in the middle of the window
    recency: 25,
    // max, decays over the active window
    regular: 10,
    availability: { "confirmed-this-week": 30, recurring: 18, inferred: 6, unknown: 0 },
    lastMinute: 6,
    gameMatchHabit: 5,
    perRecentInvite: -6,
    atWeeklyHabit: -15
    // already booked as many games this week as they usually play
  };
  var PENDING_REPLY_HOURS = 20;
  function weekStart(date) {
    const order = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
    return addDays(date, -order.indexOf(weekdayOf(date)));
  }
  function gamesInWeek(pbpId, date, matches = []) {
    const from = weekStart(date);
    const to = addDays(from, 6);
    return matches.filter((m) => m.date >= from && m.date <= to && m.status !== "cancelled" && m.players.some((p) => p.pbpId === pbpId)).length;
  }
  function slotMatch(slots, day, block) {
    return !!slots?.some((s) => s.day === day && s.block === block);
  }
  function candidatesFor(v, ctx) {
    const m = v.match;
    const inMatch = new Set(m.players.map((p) => p.pbpId));
    const people = personIndex(ctx.knowledge);
    const day = weekdayOf(m.date);
    const block = timeBlockOf(m.start);
    const s0 = hhmmToMinutes(m.start);
    const e0 = hhmmToMinutes(m.end);
    const today = vancouverToday(ctx.now);
    const excluded = {};
    const ex = (why) => excluded[why] = (excluded[why] ?? 0) + 1;
    const weekAgo = ctx.now.getTime() - 7 * 864e5;
    const list = [];
    if (v.window.overSpread) return { list, excluded: { "existing players already over 0.5 apart": 1 } };
    for (const p of ctx.roster) {
      if (inMatch.has(p.pbpId)) continue;
      if (people.sameAny(p.pbpId, p.name, m.players)) {
        ex("already in this game under another account");
        continue;
      }
      const k = ctx.knowledge[String(p.pbpId)];
      if (k?.staff?.value || people.staff(p.pbpId, p.name)) continue;
      if (p.coach) {
        ex("coach account");
        continue;
      }
      if (k?.consent?.value === "no") {
        ex("opted out");
        continue;
      }
      if (k?.paused?.value) {
        ex("paused");
        continue;
      }
      if (ctx.invitations.some((i) => i.pbpId === p.pbpId && i.matchId === m.id && i.status !== "drafted")) {
        ex("already invited to this match");
        continue;
      }
      const open = ctx.invitations.filter((i) => i.pbpId === p.pbpId && i.matchId !== m.id && (i.status === "sent" || i.status === "interested"));
      const openMatches = open.map((i) => ctx.matches?.find((x) => x.id === i.matchId)).filter((x) => !!x);
      if (openMatches.some((x) => x.date === m.date && hhmmToMinutes(x.start) < e0 && s0 < hhmmToMinutes(x.end))) {
        ex("already invited to another game at this time");
        continue;
      }
      const conflicts = [...people.ids(p.pbpId)].some((id) => ctx.busy.get(id)?.some((b) => b.start < e0 && s0 < b.end)) || !!ctx.matches?.some(
        (x) => x.id !== m.id && x.date === m.date && x.status !== "cancelled" && hhmmToMinutes(x.start) < e0 && s0 < hhmmToMinutes(x.end) && people.sameAny(p.pbpId, p.name, x.players)
      );
      if (conflicts) {
        ex("booked at an overlapping time");
        continue;
      }
      const rating = effectiveRating(p.rating, k, ctx.now);
      const r = usableRating(rating);
      if (r == null) {
        ex(rating.status === "missing" ? "no rating" : "rating needs assessment");
        continue;
      }
      if (!fitsWindow(r, v.window)) continue;
      const reasons = [];
      const cautions = [];
      let score = 0;
      if (v.window.min != null && v.window.max != null && v.window.max > v.window.min) {
        const c = (v.window.min + v.window.max) / 2;
        const half = (v.window.max - v.window.min) / 2;
        score += CANDIDATE_WEIGHTS.ratingCentre * (1 - Math.min(1, Math.abs(r - c) / half));
      } else score += CANDIDATE_WEIGHTS.ratingCentre / 2;
      reasons.push(`Rating ${rating.label}`);
      if (p.lastVisit) {
        const ago = daysBetween(p.lastVisit, today);
        score += CANDIDATE_WEIGHTS.recency * Math.max(0, 1 - ago / Math.max(1, ctx.settings.activeDays * 2));
        reasons.push(ago <= 0 ? "Played today" : `Last played ${ago} day${ago === 1 ? "" : "s"} ago`);
      }
      if (p.visits >= ctx.settings.regularVisits) {
        score += CANDIDATE_WEIGHTS.regular;
        reasons.push(`Regular (${p.visits} visits)`);
      }
      if (p.lastVisitType && /game/i.test(p.lastVisitType)) {
        score += CANDIDATE_WEIGHTS.gameMatchHabit;
        reasons.push("Last visit was an open match");
      }
      let availability = "unknown";
      const thisWeekValid = k?.thisWeek && (!k.thisWeek.validUntil || new Date(k.thisWeek.validUntil) >= ctx.now);
      if (thisWeekValid && slotMatch(k.thisWeek.value, day, block)) availability = "confirmed-this-week";
      else if (slotMatch(k?.recurring?.value, day, block)) availability = "recurring";
      score += CANDIDATE_WEIGHTS.availability[availability];
      if (availability === "confirmed-this-week") reasons.push("Said they're free this slot this week");
      else if (availability === "recurring") reasons.push(`Usually free ${day} ${block}`);
      else cautions.push("Availability unknown: needs confirmation");
      if (k?.lastMinute?.value && v.minutesToStart < 6 * 60) {
        score += CANDIDATE_WEIGHTS.lastMinute;
        reasons.push("Likes last-minute games");
      }
      const booked = gamesInWeek(p.pbpId, m.date, ctx.matches);
      const habit = k?.gamesPerWeek?.value;
      if (habit && booked >= habit) {
        score += CANDIDATE_WEIGHTS.atWeeklyHabit;
        cautions.push(`Already booked ${booked} game${booked === 1 ? "" : "s"} this week (usually plays ${habit})`);
      } else if (booked) reasons.push(`Booked ${booked} other game${booked === 1 ? "" : "s"} this week`);
      const invitesLast7 = ctx.invitations.filter((i) => i.pbpId === p.pbpId && i.sentAt && new Date(i.sentAt).getTime() > weekAgo).length;
      if (invitesLast7) {
        score += CANDIDATE_WEIGHTS.perRecentInvite * invitesLast7;
        cautions.push(`Invited ${invitesLast7}\xD7 in the last 7 days`);
      }
      const cap = ctx.settings.invitesPerPlayerPerWeek;
      let canInvite = true;
      if (cap != null && invitesLast7 >= cap) {
        canInvite = false;
        cautions.push(`At your weekly invite limit (${cap})`);
      }
      const pending = ctx.invitations.find(
        (i) => i.pbpId === p.pbpId && i.matchId !== m.id && i.status === "sent" && i.sentAt && ctx.now.getTime() - new Date(i.sentAt).getTime() < PENDING_REPLY_HOURS * 36e5
      );
      if (pending) {
        canInvite = false;
        const h = Math.max(1, Math.round((ctx.now.getTime() - new Date(pending.sentAt).getTime()) / 36e5));
        cautions.push(`Waiting on a reply to another invite (sent ${h} h ago)`);
      }
      if (openMatches.length) cautions.push(`Has ${openMatches.length} open invite${openMatches.length > 1 ? "s" : ""} for another game`);
      const consent = k?.consent?.value === "yes" ? "yes" : "unknown";
      if (consent !== "yes") cautions.push("No recorded invite consent: personal message only");
      const publicFit = m.restricted ? "ok" : publicFitOf(r, m);
      if (publicFit === "below-public-min") cautions.push(`Below the public minimum (${fmtRating(m.minRating)}): can't register alone, you'd need to add them in PlaybyPoint`);
      if (publicFit === "above-public-max") cautions.push(`Above the public maximum (${fmtRating(m.maxRating)}): can't register alone, you'd need to add them in PlaybyPoint`);
      const recent = p.lastVisit ? daysBetween(p.lastVisit, today) : null;
      const topReason = availability === "confirmed-this-week" ? "Free this slot this week" : availability === "recurring" ? `Usually free ${day} ${block}` : recent != null && recent <= 3 ? recent <= 0 ? "Played today" : `Played ${recent}d ago` : p.visits >= ctx.settings.regularVisits ? `Regular \xB7 ${p.visits} visits` : recent != null ? `Played ${recent}d ago` : "Rating fits";
      list.push({ player: p, rating, availability, score: round2(score), reasons, cautions, canInvite, invitesLast7, consent, publicFit, topReason });
    }
    list.sort((a, b) => b.score - a.score);
    return { list, excluded };
  }
  function recruitmentProgress(matchId, list, invitations) {
    const forMatch = invitations.filter((i) => i.matchId === matchId);
    const interested = forMatch.filter((i) => i.status === "interested").length;
    const awaiting = forMatch.filter((i) => i.status === "sent").length;
    const contacted = new Set(forMatch.filter((i) => i.status !== "drafted").map((i) => i.pbpId));
    const fresh = list.filter((c) => !contacted.has(c.player.pbpId) && c.canInvite && (c.publicFit ?? "ok") === "ok");
    const availableUncontacted = fresh.filter((c) => c.availability === "confirmed-this-week" || c.availability === "recurring").length;
    const unknownUncontacted = fresh.length - availableUncontacted;
    return { interested, awaiting, availableUncontacted, unknownUncontacted, realistic: interested + availableUncontacted };
  }
  function staffFallback(v, roster, knowledge, payingCandidates, invitations = []) {
    const people = personIndex(knowledge);
    const staff = Object.values(knowledge).filter((k) => k.staff?.value && !people.sameAny(k.pbpId, k.name, v.match.players)).map((k) => ({ pbpId: k.pbpId, name: k.name ?? roster.find((r) => r.pbpId === k.pbpId)?.name ?? `Player ${k.pbpId}` }));
    const progress = Array.isArray(payingCandidates) ? recruitmentProgress(v.match.id, payingCandidates, invitations) : { interested: 0, awaiting: 0, availableUncontacted: 0, unknownUncontacted: payingCandidates, realistic: 0 };
    const late = v.stage === "final-call" || v.stage === "three-hours";
    const recommend = v.missing > 0 && late && progress.realistic < v.missing;
    const headsUp = !recommend && v.missing > 0 && v.stage === "six-hours" && progress.realistic === 0;
    return {
      staff,
      recommend,
      headsUp,
      progress,
      note: recommend ? `${progress.realistic === 0 ? "No paying player has said yes or is known to be free" : `Only ${progress.realistic} paying player${progress.realistic === 1 ? " has" : "s have"} said yes or ${progress.realistic === 1 ? "is" : "are"} known to be free`} for ${v.missing} spot${v.missing === 1 ? "" : "s"}, this close to start. A staff member could save the game: check who's working and that the desk stays covered. Staff spots are comped.` : headsUp ? "No one interested or known to be free yet. Line up a staff option in case paying players don't come through." : "Staff are the fallback. Keep recruiting paying players first.",
      // Connecteam isn't connected yet, so who is working is unknown.
      workingKnown: false
    };
  }
  function matchRisk(v, list, invitations) {
    if (v.missing === 0 || v.stage === "started" || v.match.status === "cancelled") return { level: "none", reasons: [] };
    const prog = recruitmentProgress(v.match.id, list, invitations);
    const pool = list.filter((c) => c.canInvite && (c.publicFit ?? "ok") === "ok").length + prog.interested + prog.awaiting;
    const close = v.stage === "final-call" || v.stage === "three-hours" || v.stage === "six-hours";
    const soonish = v.stage === "morning" || v.stage === "day-before";
    const reasons = [];
    const short = `${v.missing} spot${v.missing === 1 ? "" : "s"} open`;
    if (v.window.overSpread) return { level: "high", reasons: ["Paying players already over 0.5 apart: needs your decision"] };
    if (pool < v.missing) {
      reasons.push(pool === 0 ? "No eligible paying players left to ask" : `Only ${pool} eligible paying player${pool === 1 ? "" : "s"} for ${short}`);
      return { level: "high", reasons };
    }
    if (close && prog.realistic < v.missing) {
      reasons.push(`${short}, ${STAGE_LABEL[v.stage].toLowerCase()}`, prog.realistic ? `Only ${prog.realistic} said yes or known free` : "Nobody has said yes or is known to be free");
      return { level: "high", reasons };
    }
    if (soonish && prog.realistic < v.missing && (v.missing >= 2 || pool < v.missing * 3)) {
      reasons.push(`${short} ${v.stage === "morning" ? "today" : "tomorrow"}`, pool < v.missing * 3 ? `Small pool (${pool} eligible)` : "Nobody known to be free yet");
      return { level: "medium", reasons };
    }
    if (v.recentLeave) return { level: "medium", reasons: [short, "A player left in the last 24 hours"] };
    if (v.stage === "later" && v.missing >= 3 && prog.realistic === 0) return { level: "medium", reasons: [`${short} later this week`, "Nobody known to be free yet"] };
    return { level: "low", reasons: [short, prog.realistic ? `${prog.realistic} said yes or known free` : `${pool} eligible to ask`] };
  }
  function freshnessOf(retrievedAt, now) {
    if (!retrievedAt) return { level: "none", ageMinutes: null, label: "No data yet" };
    const age = Math.round((now.getTime() - new Date(retrievedAt).getTime()) / 6e4);
    const label = age < 1 ? "just now" : age < 60 ? `${age} min ago` : age < 48 * 60 ? `${Math.round(age / 60)} h ago` : `${Math.round(age / 1440)} days ago`;
    if (age <= 30) return { level: "fresh", ageMinutes: age, label };
    if (age <= 6 * 60) return { level: "recent", ageMinutes: age, label };
    return { level: "stale", ageMinutes: age, label };
  }
  function busyMap(snap, date) {
    const map = /* @__PURE__ */ new Map();
    for (const m of snap.matches) {
      if (m.date !== date) continue;
      for (const p of m.players) {
        const arr = map.get(p.pbpId) ?? [];
        arr.push({ start: hhmmToMinutes(m.start), end: hhmmToMinutes(m.end) });
        map.set(p.pbpId, arr);
      }
    }
    return map;
  }

  // agents/padel/lib/invitations.ts
  function levelPhrase(anchors, window) {
    if (anchors.length) {
      const avg = anchors.reduce((a, b) => a + b, 0) / anchors.length;
      return `${fmtRating(Math.round(avg * 2) / 2)} level`;
    }
    if (window.min != null && window.max != null) return `${fmtRating(window.min)}\u2013${fmtRating(window.max)} level`;
    return "open";
  }
  var counter = 0;
  var newId = () => `inv-${Date.now().toString(36)}-${(counter++).toString(36)}`;
  function addDraft(list, d, now) {
    const dup = d.matchId ? list.find((i) => i.pbpId === d.pbpId && i.matchId === d.matchId && !(d.purpose === "follow-up" && (i.status === "sent" || i.status === "no-response"))) : void 0;
    if (dup) return { list, duplicate: dup };
    const iso = now.toISOString();
    return {
      list: [...list, { id: newId(), ...d, status: "drafted", createdAt: iso, sentAt: null, updatedAt: iso, registrationVerified: false }],
      duplicate: null
    };
  }
  function setStatus(list, id, status, now) {
    const iso = now.toISOString();
    return list.map(
      (i) => i.id !== id ? i : {
        ...i,
        status,
        sentAt: status === "drafted" ? null : i.sentAt ?? iso,
        updatedAt: iso,
        // "interested" is not "registered": only a snapshot can verify registration.
        registrationVerified: status === "registered" ? i.registrationVerified : false
      }
    );
  }
  function verifyRegistrations(list, matches, now) {
    let verified = 0;
    const iso = now.toISOString();
    const out = list.map((i) => {
      if (!i.matchId || i.registrationVerified) return i;
      const m = matches.find((x) => x.id === i.matchId);
      if (!m || !m.players.some((p) => p.pbpId === i.pbpId)) return i;
      if (i.status === "drafted") return i;
      verified++;
      return { ...i, status: "registered", registrationVerified: true, updatedAt: iso };
    });
    return { list: out, verified };
  }

  // agents/padel/lib/store.ts
  function validateSnapshot(v) {
    if (!v || typeof v !== "object") return { ok: false, error: "That isn't a Matchmaker snapshot." };
    const s = v;
    if (s.schema !== 1) return { ok: false, error: "Unknown snapshot version." };
    if (!s.retrievedAt || Number.isNaN(Date.parse(s.retrievedAt))) return { ok: false, error: "Snapshot has no retrieval time." };
    if (!Array.isArray(s.days) || !Array.isArray(s.matches)) return { ok: false, error: "Snapshot is missing its schedule." };
    if (!["complete", "partial", "failed"].includes(s.status)) return { ok: false, error: "Snapshot has no retrieval status." };
    for (const m of s.matches) {
      if (!m.id || !/^\d{4}-\d{2}-\d{2}$/.test(m.date) || !/^\d{2}:\d{2}$/.test(m.start) || !Array.isArray(m.players)) {
        return { ok: false, error: "A match in the snapshot is incomplete." };
      }
    }
    return { ok: true, snapshot: s };
  }

  // agents/padel/core.ts
  var SITE = "https://vancouver.padelfvr.ca";
  var AGENT_DEFAULTS = {
    /** Most WhatsApp messages the agent sends in one day (all games together). */
    dailySendCap: 40,
    /** Most invites one player gets in 7 days. */
    invitesPerPlayerPerWeek: 3,
    /** No sending outside these Vancouver hours. */
    quietBefore: "09:00",
    quietAfter: "21:30",
    /** How many players to ask per open spot in one wave. */
    perSpotEarly: 2,
    // day before / morning
    perSpotLate: 3
    // six hours or closer
  };
  function withDefaults(s = {}) {
    return { ...DEFAULT_SETTINGS, ...AGENT_DEFAULTS, ...s };
  }
  var vanDay = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver" }).format(d);
  var vanHHMM = (d) => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Vancouver", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  function buildPlan(snapshotIn, state2, now) {
    const v = validateSnapshot(typeof snapshotIn === "string" ? JSON.parse(snapshotIn) : snapshotIn);
    if (!v.ok) throw new Error("Snapshot rejected: " + v.error);
    const snap = v.snapshot;
    const { knowledge, settings } = state2;
    const { list: invites, verified } = verifyRegistrations(state2.invites, snap.matches, now);
    const roster = snap.roster?.players?.length ? snap.roster.players : state2.roster ?? [];
    const fresh = freshnessOf(snap.retrievedAt, now);
    const games = [];
    for (const m of snap.matches) {
      const view = analyzeMatch(m, knowledge, now);
      if (view.missing === 0 || view.stage === "started" || m.status === "cancelled") continue;
      const ctx = { roster, knowledge, invitations: invites, busy: busyMap(snap, m.date), settings, now, matches: snap.matches };
      const { list, excluded } = candidatesFor(view, ctx);
      const risk = matchRisk(view, list, invites);
      const priority = prioritize(view, list.filter((c) => c.canInvite).length);
      const staff = staffFallback(view, roster, knowledge, list, invites);
      const progress = recruitmentProgress(m.id, list, invites);
      const late = ["six-hours", "three-hours", "final-call"].includes(view.stage);
      const wave = Math.max(0, view.missing * (late ? settings.perSpotLate : settings.perSpotEarly) - progress.awaiting - progress.interested);
      games.push({
        matchId: m.id,
        url: m.url,
        date: m.date,
        start: m.start,
        end: m.end,
        court: m.court,
        capacity: m.capacity,
        missing: view.missing,
        stage: view.stage,
        minutesToStart: view.minutesToStart,
        price: m.pricePerPlayer || null,
        publicRange: [m.minRating, m.maxRating].map((r) => fmtRating(r)).join("\u2013"),
        playersIn: m.players.map((p) => ({ name: p.name, rating: p.rating, staff: isStaff(p.pbpId, knowledge, p.name) })),
        window: view.window,
        flags: view.flags,
        priority: priority.score,
        risk,
        progress,
        staff: { recommend: staff.recommend, headsUp: staff.headsUp, note: staff.note, names: staff.staff.map((s) => s.name) },
        /** Who to message now, best first. Empty when this wave is already out. */
        sendNow: shortlist(list, wave).map((c) => ({
          pbpId: c.player.pbpId,
          name: c.player.name,
          rating: c.rating.value,
          availability: c.availability,
          why: c.topReason,
          cautions: c.cautions,
          lastVisit: c.player.lastVisit,
          visits: c.player.visits,
          invitesLast7: c.invitesLast7
        })),
        /** Link players use to join (the club website, as Yus shares it). */
        joinLink: /^RES/.test(m.id) ? `${SITE}/game_matches/${m.id}` : null,
        /** Level of the game, for choosing players only. Never put it in a personal invite (Yus doesn't). */
        levelForPicking: levelPhrase(m.players.map((p) => p.rating).filter((r) => r != null), view.window),
        excluded
      });
    }
    games.sort((a, b) => b.priority - a.priority);
    const today = vanDay(now);
    const sentToday = invites.filter((i) => i.sentAt && vanDay(new Date(i.sentAt)) === today).length;
    return {
      plan: {
        builtAt: now.toISOString(),
        rosterSize: roster.length,
        rosterSource: snap.roster?.players?.length ? "snapshot" : state2.roster?.length ? "saved padel/roster" : "none",
        snapshot: { retrievedAt: snap.retrievedAt, status: snap.status, freshness: fresh.label, source: snap.source },
        limits: { dailySendCap: settings.dailySendCap, sentToday, leftToday: Math.max(0, settings.dailySendCap - sentToday), invitesPerPlayerPerWeek: settings.invitesPerPlayerPerWeek, quietBefore: settings.quietBefore, quietAfter: settings.quietAfter },
        registeredSinceLastRun: verified,
        games
      },
      invites
    };
  }
  function gate(invites, s, knowledgeConsentNo, pbpId, matchId, purpose, now) {
    const t = vanHHMM(now);
    if (t < s.quietBefore || t > s.quietAfter) return { ok: false, reason: `Quiet hours (${t} Vancouver; sending allowed ${s.quietBefore}\u2013${s.quietAfter})` };
    if (knowledgeConsentNo) return { ok: false, reason: "Player opted out of invites" };
    if (invites.some((i) => i.pbpId === pbpId && i.status === "opted-out")) return { ok: false, reason: "Player opted out of invites" };
    const today = vanDay(now);
    const sentToday = invites.filter((i) => i.sentAt && vanDay(new Date(i.sentAt)) === today).length;
    if (sentToday >= s.dailySendCap) return { ok: false, reason: `Daily cap reached (${s.dailySendCap} messages today)` };
    const week = invites.filter((i) => i.pbpId === pbpId && i.sentAt && now.getTime() - new Date(i.sentAt).getTime() < 7 * 864e5).length;
    if (s.invitesPerPlayerPerWeek != null && week >= s.invitesPerPlayerPerWeek) return { ok: false, reason: `Player already got ${week} invites this week (limit ${s.invitesPerPlayerPerWeek})` };
    const recent = invites.find((i) => i.pbpId === pbpId && i.sentAt && now.getTime() - new Date(i.sentAt).getTime() < 2 * 36e5);
    if (recent) return { ok: false, reason: "Player was messaged less than 2 hours ago" };
    const { duplicate } = addDraft(invites, { pbpId, matchId, purpose, draft: "" }, now);
    if (duplicate) return { ok: false, reason: `Already invited to this game (${duplicate.status})` };
    return { ok: true };
  }
  function sentRecord(invites, d, now) {
    const { list } = addDraft(invites.filter((i) => !(i.pbpId === d.pbpId && i.matchId === d.matchId && i.status === "drafted")), { pbpId: d.pbpId, matchId: d.matchId, purpose: d.purpose, draft: d.message }, now);
    const added = list[list.length - 1];
    return setStatus([added], added.id, "sent", now)[0];
  }

  // agents/padel/browser.ts
  var w = globalThis;
  var state = { knowledge: {}, invites: [], settings: withDefaults() };
  w.yamhubState = (s = {}) => {
    const r = s.roster;
    const roster = Array.isArray(r) ? r : r && Array.isArray(r.players) ? r.players : void 0;
    state = { knowledge: s.knowledge ?? {}, invites: s.invites ?? [], settings: withDefaults(s.settings ?? {}), roster };
    return `State loaded: ${Object.keys(state.knowledge).length} players known, ${state.invites.length} recent invites, ${roster ? roster.length : 0} saved roster players.`;
  };
  w.yamhubPlan = (now) => {
    if (!w.__yamhubSnapshot) return "No snapshot: run yamhubCollect first.";
    const { plan, invites } = buildPlan(w.__yamhubSnapshot, state, now ? new Date(now) : /* @__PURE__ */ new Date());
    state.invites = invites;
    w.__yamhubPlan = plan;
    const registered = invites.filter((i) => i.status === "registered" && i.registrationVerified);
    w.__yamhubRegistered = registered.map((i) => ({ id: i.id, status: i.status, registrationVerified: true, updatedAt: i.updatedAt }));
    const toSend = plan.games.reduce((n, g) => n + g.sendNow.length, 0);
    if (!plan.rosterSize) return `No player list: run yamhubCollect with roster: true, or pass padel/roster to yamhubState({ roster }). ${plan.games.length} short games, nobody to message.`;
    return `${plan.games.length} short games, ${toSend} players to message now, ${plan.limits.leftToday} sends left today, ${plan.registeredSinceLastRun} invited players registered since last run. Read it with yamhubShow(window.__yamhubPlan).`;
  };
  w.yamhubGate = (pbpId, matchId, purpose = "fill") => {
    const consentNo = state.knowledge[String(pbpId)]?.consent?.value === "no";
    return gate(state.invites, state.settings, consentNo, Number(pbpId), matchId, purpose, /* @__PURE__ */ new Date());
  };
  w.yamhubSent = (pbpId, matchId, purpose, message) => {
    const rec = sentRecord(state.invites, { pbpId: Number(pbpId), matchId, purpose, message }, /* @__PURE__ */ new Date());
    state.invites.push(rec);
    return rec;
  };
})();
