/*
 * Yamhub · PADEL FVR Matchmaker — PlaybyPoint snapshot collector (read-only).
 *
 * Runs inside the owner's own signed-in PlaybyPoint manager tab (Chrome), either
 * by Claude in Chrome (Cowork-assisted refresh) or pasted by the owner.
 * It only opens manager pages the owner can already see (calendar days, Game
 * Match detail pages, the All Users report, Data Hub) and reads what those
 * pages have already loaded. For play history it also sends read-only GETs to
 * two report APIs the manager pages use themselves (booking_details and
 * payments_detailed_report), with the page's own session. It never clicks a
 * button, saves, books, cancels, messages or exports, and touches no
 * credentials or cookies.
 *
 * Output: a dated JSON snapshot, shown in an overlay with a Copy button, to be
 * pasted into Yamhub's PADEL FVR workspace. It stays in the owner's browser.
 *
 * Usage (in the PlaybyPoint tab's console or via Claude in Chrome):
 *   await yamhubCollect({ days: 2, roster: true, revenue: true, eventLinks })
 *     eventLinks: the app's memory/padel-event-links text, or {title: slug}; gives events their join link.
 *   await yamhubCollect({ days: 2, roster: true, history: true, revenue: false, eventLinks, knowledge })
 *     knowledge: the app doc padel/knowledge (its staff are never put on an invite list).
 *     history: also reads the last 90 days of bookings and event payments, so padel/roster gets each
 *     player's usual days and times, event history and upcoming bookings, and each game in padel/games
 *     gets an `invite` list: the best players to ask, with phone numbers for the app's WhatsApp button.
 *   await yamhubFindPlayer("name or email")   find a player in the All Users report without its search box
 */
(function () {
  const VERSION = "2.2.0";
  // Background tabs throttle setTimeout to about once a minute, which would
  // stall a refresh. MessageChannel callbacks are not throttled, so waits use them.
  const chan = new MessageChannel();
  const queue = [];
  chan.port1.onmessage = () => {
    const t = Date.now();
    for (let i = queue.length - 1; i >= 0; i--) if (t >= queue[i].at) queue.splice(i, 1)[0].r();
    if (queue.length) chan.port2.postMessage(0);
  };
  const sleep = (ms) =>
    new Promise((r) => {
      queue.push({ at: Date.now() + ms, r });
      if (queue.length === 1) chan.port2.postMessage(0);
    });
  const status = (s) => {
    window.__yamhubStatus = s;
    const el = document.getElementById("yamhub-collector-status");
    if (el) el.textContent = s;
  };

  function fiberOf(el) {
    const k = el && Object.keys(el).find((x) => x.startsWith("__reactFiber"));
    return k ? el[k] : null;
  }
  function upProps(el, pred, depth = 12) {
    let f = fiberOf(el);
    for (let d = 0; d < depth && f; d++, f = f.return) if (f.memoizedProps && pred(f.memoizedProps)) return f.memoizedProps;
    return null;
  }
  function upState(el, pred, depth = 45) {
    let f = fiberOf(el);
    for (let d = 0; d < depth && f; d++, f = f.return) {
      const st = f.stateNode && f.stateNode.state;
      if (st && typeof st === "object" && pred(st)) return st;
    }
    return null;
  }
  async function waitFor(fn, timeout = 15000, every = 400) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try {
        const v = fn();
        if (v) return v;
      } catch (e) {
        /* page still rendering */
      }
      await sleep(every);
    }
    return null;
  }
  async function go(hash) {
    if (location.hash === hash) {
      location.hash = "#/";
      await sleep(300);
    }
    location.hash = hash;
    await sleep(900);
  }
  const pad = (n) => String(n).padStart(2, "0");
  const hhmm = (sec) => `${pad(Math.floor(sec / 3600))}:${pad(Math.floor((sec % 3600) / 60))}`;
  function vancouverToday() {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    return p; // YYYY-MM-DD
  }
  function addDays(date, n) {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }
  function kindOf(p, text) {
    const k = String(p.kind || "").toLowerCase();
    if (k.includes("game")) return "game_match";
    if (/clinic/.test(k) || /^Clinic/.test(text)) return "clinic";
    if (/event/.test(k) || /^Event/.test(text)) return "event";
    if (/lesson/.test(k) || /^Lesson/.test(text)) return "lesson";
    if (/reserv/.test(k) || /^Reservation/.test(text)) return "reservation";
    return "other";
  }
  // Americanos, FVRcanos, open play and socials are booked as clinics or events in PlaybyPoint.
  function groupKind(kind, title) {
    if (/tournament|showdown/i.test(title)) return "tournament";
    if (/league/i.test(title)) return "league";
    if (/americano|fvrcano|mexicano|open play|social|bring a friend|date night|round robin/i.test(title)) return "social";
    if (/clinic|coach|academy|assessment/i.test(title)) return "clinic";
    return kind;
  }
  const num = (v) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
  const isoOrRaw = (t) => {
    const d = new Date(t);
    return Number.isNaN(d.getTime()) ? String(t) : d.toISOString();
  };

  /* ---------------- Calendar day ---------------- */
  async function readDay(date) {
    await go(`#/calendar/date/${date}`);
    const table = await waitFor(() => document.querySelector(".reservations_table"), 15000);
    if (!table) return { date, status: "failed", bookings: [], error: "Calendar did not load" };
    // Wait until block count is stable for ~1.5 s (blocks render progressively).
    let last = -1;
    let stable = 0;
    for (let i = 0; i < 30 && stable < 4; i++) {
      const n = document.querySelectorAll(".book_item_col_content").length;
      stable = n === last ? stable + 1 : 0;
      last = n;
      await sleep(400);
    }
    const blocks = [...document.querySelectorAll(".book_item_col_content")];
    const bookings = [];
    let wrongDate = 0;
    for (const el of blocks) {
      const p = upProps(el, (x) => "reservation_id" in x && "hour_start" in x);
      if (!p) continue;
      const d = p.date && p.date._i ? String(p.date._i).slice(0, 10) : null;
      if (d && d !== date) {
        wrongDate++;
        continue;
      }
      const text = el.innerText || "";
      let kind = kindOf(p, text);
      // Coach private-lesson availability shows as "Clinic ... Private Lesson" blocks (capacity 1): not a group event.
      if ((kind === "clinic" || kind === "event") && /private/i.test(text)) kind = "lesson";
      // For clinics and events the block label ("4 / 8") holds the true booked / capacity;
      // reservationCapacity is always 1 there.
      const label = /(\d+)\s*\/\s*(\d+)/.exec(text);
      const group = kind === "clinic" || kind === "event";
      const capacity = group
        ? (label ? Number(label[2]) : null) ?? num(p.clinicLessonCapacity) ?? num(p.reservationCapacity)
        : num(p.reservationCapacity) ?? num(p.clinicLessonCapacity);
      const count = group
        ? (label ? Number(label[1]) : null) ?? num(p.clinicLessonPlayerCount) ?? num(p.reservationPlayerCount)
        : num(p.reservationPlayerCount) ?? num(p.clinicLessonPlayerCount);
      // Line 2 of an event block is its title; on a Game Match it is the first player's name.
      const title = kind === "game_match" ? "Game Match" : (text.split("\n").map((x) => x.trim()).filter(Boolean)[1] || "").slice(0, 120);
      if (group && capacity === 1) kind = "lesson"; // one-person "clinic" = a private lesson slot
      else if (group) kind = groupKind(kind, title);
      bookings.push({
        title,
        id: p.reservation_id || `${date}-${p.court_name}-${p.hour_start}`,
        kind,
        date,
        start: hhmm(p.hour_start),
        end: hhmm(p.hour_end),
        court: p.court_name || "",
        capacity,
        count,
        status: /Full Game Match/.test(text) ? "full" : String(p.extended_status || p.initial_status || ""),
        publicGame: !!p.public_game,
        restricted: !!p.gameMatchRestricted,
        totalPreTax: num(p.reservation_total),
      });
    }
    // One event on two courts shows as two blocks with the same title and time: merge them.
    const merged = [];
    for (const b of bookings) {
      const twin = ["event", "clinic", "social", "tournament", "league"].includes(b.kind) && b.title
        ? merged.find((x) => x.kind === b.kind && x.title === b.title && x.start === b.start && x.end === b.end)
        : null;
      if (!twin) { merged.push(b); continue; }
      twin.court = twin.court + " + " + b.court;
      // The label usually shows the whole event's numbers on each block; only add when they differ.
      if (b.capacity != null && b.capacity !== twin.capacity) twin.capacity = (twin.capacity ?? 0) + b.capacity;
      if (b.count != null && b.count !== twin.count) twin.count = (twin.count ?? 0) + b.count;
    }
    bookings.length = 0;
    bookings.push(...merged);
    if (wrongDate && !bookings.length) return { date, status: "failed", bookings: [], error: "Calendar showed a different date" };
    if (!blocks.length) {
      // Empty days are possible but rare; the grid also sometimes fails to render.
      return { date, status: "partial", bookings: [], error: "No bookings rendered: the day may be empty or the calendar did not draw" };
    }
    return { date, status: "complete", bookings };
  }

  /* ---------------- Game Match detail ---------------- */
  async function readMatch(b) {
    await go(`#/reservations/i/${b.id}`);
    const st = await waitFor(() => {
      const anchor = [...document.querySelectorAll("h1,h2,h3,h4,div,span")].find((e) => e.children.length === 0 && /ACTIVITY LOG/i.test(e.textContent || ""));
      // The page keeps the RES code in reservation.id (reservation_id is numeric there).
      return anchor && upState(anchor, (s) => s.reservation && (s.reservation.id === b.id || s.reservation.reservation_id === b.id) && Array.isArray(s.reservation.players));
    }, 15000);
    if (!st) return { error: `Game Match ${b.start} ${b.court}: detail page did not load` };
    const r = st.reservation;
    const ppp = r.price_data_per_player || {};
    const users = Array.isArray(ppp.prices_per_user) ? ppp.prices_per_user : [];
    const fares = users.map((u) => u.price || {}).filter((p) => num(p.original_reservation_fare) != null);
    const std = fares.sort((a, c) => Number(c.original_reservation_fare) - Number(a.original_reservation_fare))[0];
    const pays = Array.isArray(r.payments) ? r.payments : [];
    const players = (r.players || []).map((p) => {
      const fare = std ? Number(std.original_reservation_fare) : 0;
      const pay = pays.find((x) => x.user_name && p.name && x.user_name === p.name);
      return {
        pbpId: Number(p.id),
        name: String(p.name || ""),
        rating: p.current_rating && num(p.current_rating.double),
        affiliation: p.user_affiliation || undefined,
        paid: !!p.paid,
        free: !!(pay && fare > 0 && Number(pay.discount) >= fare - 0.01),
      };
    });
    return {
      match: {
        id: b.id,
        url: typeof r.url === "string" && r.url.startsWith("https://") ? r.url : null,
        date: b.date,
        start: hhmm(r.hour_start ?? 0) || b.start,
        end: hhmm(r.hour_end ?? 0) || b.end,
        court: b.court,
        capacity: b.capacity || 4,
        players,
        minRating: num(r.min_ntrp),
        maxRating: num(r.max_ntrp),
        restricted: !!r.game_match_restricted,
        status: String(r.extended_status || r.status || b.status),
        pricePerPlayer: std && Number(std.original_reservation_fare) > 0 ? Number(std.original_reservation_fare) : null,
        taxPerPlayer: std ? num(std.tax) : null,
        hours: std ? num(std.total_hours) : null,
        activity: (r.activities || []).map((a) => ({ action: String(a.action || "").trim().split(/\s+/)[0].toLowerCase(), time: isoOrRaw(a.time) })),
        createdAt: r.created_at ? isoOrRaw(r.created_at) : null,
      },
    };
  }

  /* ---------------- Player roster (All Users report) ---------------- */
  async function readRoster(lookbackDays, maxPages) {
    const today = vancouverToday();
    const cutoff = addDays(today, -lookbackDays);
    const players = [];
    let pagesTotal = null;
    let page = 1;
    for (; page <= maxPages; page++) {
      status(`Reading players, page ${page}`);
      await go(`#/reports/players2?order=last_visit_date_desc&page=${page}`);
      const st = await waitFor(() => {
        const el = document.querySelector(".Players2Report");
        const s = el && upState(el, (x) => x.response && x.response.meta);
        return s && !s.loading && s.response.meta.page && s.response.meta.page.current === page ? s : null;
      }, 20000);
      if (!st) return { status: page > 1 ? "partial" : "failed", pagesRead: page - 1, pagesTotal, players, error: `Player report page ${page} did not load` };
      pagesTotal = st.response.meta.page.total;
      let older = false;
      for (const u of st.response.data || []) {
        const last = u.last_visit_date ? String(u.last_visit_date).slice(0, 10) : null;
        if (!last || last < cutoff) {
          older = true;
          continue;
        }
        players.push({
          pbpId: Number(u.id),
          name: `${u.first_name || ""} ${u.last_name || ""}`.trim(),
          rating: u.ratings && u.ratings.nprp ? num(u.ratings.nprp.rating) : null,
          visits: Number(u.visits || 0),
          firstVisit: u.first_visit_date ? String(u.first_visit_date).slice(0, 10) : null,
          lastVisit: last,
          lastVisitType: u.last_visit_category || null,
          member: /^member$/i.test(String(u.association || "")),
          coach: !!u.teacher,
          phone: waPhone(u.phone_number),
        });
      }
      if (older || page >= pagesTotal) break;
      await sleep(600);
    }
    return { status: "complete", pagesRead: Math.min(page, maxPages), pagesTotal, players };
  }


  /* ---------------- Play history (report APIs, read only) ---------------- */
  // Phone number as wa.me wants it: digits with country code. 10 digits = North America.
  function waPhone(raw) {
    const d = String(raw || "").replace(/\D/g, "");
    if (d.length === 10) return "1" + d;
    if (d.length === 11 && d[0] === "1") return d;
    if (d.length >= 11 && d.length <= 15) return d;
    return null;
  }
  // Opens a report page and takes the API address it calls (with its facility_id), so requests match the page's own.
  async function reportApi(page, api) {
    await go(`#/reports/${page}`);
    const e = await waitFor(() => performance.getEntriesByType("resource").filter((x) => x.name.includes(`/api/reports/${api}`)).pop(), 20000);
    return e ? new URL(e.name) : null;
  }
  async function getPages(url, key, maxPages) {
    const rows = [];
    for (let page = 1; page <= maxPages; page++) {
      url.searchParams.set("page", String(page));
      const r = await fetch(url.toString(), { credentials: "include", headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error(`${key} page ${page}: HTTP ${r.status}`);
      const j = await r.json();
      rows.push(...(j[key] || []));
      status(`Reading ${key} ${page}/${j.meta && j.meta.page ? j.meta.page.total : "?"}`);
      if (!j.meta || !j.meta.page || page >= j.meta.page.total) break;
      await sleep(250);
    }
    return rows;
  }
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const blockOf = (min) => (min < 720 ? "morning" : min < 1020 ? "afternoon" : min < 1260 ? "evening" : "late");
  const dowOf = (date) => DOW[new Date(date + "T12:00:00Z").getUTCDay()];
  const eventTitle = (sub) => String(sub || "").replace(/\s+-\s+[A-Z][a-z]{2} \d{1,2} \d{4}\s*$/, "").replace(/\s+-\s*$/, "").replace(/\s+/g, " ").trim();
  const MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
  function eventDate(sub, fallback) {
    const m = /([A-Z][a-z]{2}) (\d{1,2}) (\d{4})\s*$/.exec(String(sub || ""));
    return m && MON[m[1]] ? `${m[3]}-${pad(MON[m[1]])}-${pad(Number(m[2]))}` : fallback;
  }
  // Per player: how often they play each weekday/time block, what kinds of things they book,
  // which events they came to, and what they are already booked on in the next days.
  async function readHistory(lookbackDays, players) {
    const today = vancouverToday();
    const from = addDays(today, -lookbackDays), to = addDays(today, 7);
    const errors = [];
    const byId = new Map();
    const get = (id) => {
      if (!byId.has(id)) byId.set(id, { n: 0, slots: {}, kinds: {}, events: {}, upcoming: [] });
      return byId.get(id);
    };
    let bookings = [], payments = [];
    try {
      const u = await reportApi("booking_details", "booking_details");
      if (!u) throw new Error("Booking details report did not load");
      u.searchParams.set("from", from); u.searchParams.set("to", to); u.searchParams.set("date_filtered_by", "reservation_date");
      bookings = await getPages(u, "booking_details", 120);
    } catch (e) { errors.push("History (bookings): " + e.message); }
    try {
      const u = await reportApi("transactions_detailed", "payments_detailed_report");
      if (!u) throw new Error("Payments report did not load");
      u.searchParams.set("from", from); u.searchParams.set("to", today); u.searchParams.set("category", "event");
      payments = await getPages(u, "payments", 60);
    } catch (e) { errors.push("History (events): " + e.message); }
    for (const b of bookings) {
      if (/cancel/i.test(String(b.status || ""))) continue;
      const date = String(b.reservation_date || "").slice(0, 10);
      if (!date) continue;
      const start = Number(b.hour_start) / 60, end = Number(b.hour_end) / 60;
      const kind = String(b.category || "reservation");
      for (let i = 1; i <= 6; i++) {
        const id = Number(b[`player_id_${i}`]);
        if (!id) continue;
        const h = get(id);
        if (date >= today) { h.upcoming.push(`${date} ${hhmm(start * 60)}-${hhmm(end * 60)}`); continue; }
        h.n++;
        const slot = `${dowOf(date)} ${blockOf(start)}`;
        h.slots[slot] = (h.slots[slot] || 0) + 1;
        h.kinds[kind] = (h.kinds[kind] || 0) + 1;
      }
    }
    // Event payments carry the payer's name only: match it to the roster by full name.
    const byName = new Map();
    for (const p of players) {
      const k = titleKey(p.name);
      byName.set(k, byName.has(k) ? null : p.pbpId); // same name twice: ambiguous, skip
    }
    let unmatched = 0;
    for (const p of payments) {
      if (/refund|revers/i.test(String(p.status || "")) || p.reversed_at) continue;
      const id = byName.get(titleKey(p.user_name));
      if (!id) { unmatched++; continue; }
      const title = eventTitle(p.subcategory);
      if (!title) continue;
      const h = get(id);
      h.kinds.event = (h.kinds.event || 0) + 1;
      h.events[title] = (h.events[title] || 0) + 1;
      const d = eventDate(p.subcategory, String(p.captured_at || p.created_at || "").slice(0, 10));
      if (d >= today) h.upcoming.push(`${d} event ${title}`);
    }
    const top = (o, n) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n));
    for (const p of players) {
      const h = byId.get(p.pbpId);
      p.habit = h ? { n: h.n, slots: top(h.slots, 6), kinds: h.kinds, events: top(h.events, 5) } : { n: 0, slots: {}, kinds: {}, events: {} };
      p.upcoming = h ? h.upcoming.slice(0, 10) : [];
    }
    return { status: errors.length ? "partial" : "complete", from, to, bookings: bookings.length, eventPayments: payments.length, unmatchedEventPayments: unmatched, errors };
  }

  /* ---------------- Revenue (Data Hub) ---------------- */
  async function readRevenue() {
    await go("#/executive_dashboard");
    const text = await waitFor(() => {
      const f = document.querySelector("iframe");
      const t = f && f.contentDocument && f.contentDocument.body && f.contentDocument.body.innerText;
      return t && /Trailing 12 Months/.test(t) && /\(MTD\)/.test(t) ? t : null;
    }, 25000);
    if (!text) return { status: "failed", monthToDate: null, lastMonth: null, basis: "Data Hub" };
    const seg = text.slice(text.indexOf("Trailing 12 Months"), text.indexOf("(MTD)"));
    const vals = [...seg.matchAll(/\$([\d,]+)\n/g)].map((m) => Number(m[1].replace(/,/g, ""))).filter((n) => n > 1000);
    const mtd = vals.length ? vals[vals.length - 1] : null;
    const lastMonth = vals.length > 1 ? vals[vals.length - 2] : null;
    return { status: mtd != null ? "complete" : "failed", monthToDate: mtd, lastMonth, basis: "PlaybyPoint Data Hub, cash basis (tax treatment not confirmed)" };
  }

  /* ---------------- Overlay ---------------- */
  function overlay(snapshot, summary) {
    document.getElementById("yamhub-collector")?.remove();
    const box = document.createElement("div");
    box.id = "yamhub-collector";
    box.style.cssText = "position:fixed;z-index:2147483647;right:16px;bottom:16px;width:340px;background:#1b1410;color:#fbe9d0;font:14px/1.4 system-ui;border:2px solid #f3b25a;border-radius:10px;padding:14px;box-shadow:0 8px 30px rgba(0,0,0,.4)";
    box.innerHTML = `<strong style="font-size:15px">Yamhub snapshot ready</strong>
      <p id="yamhub-collector-status" style="margin:6px 0 10px"></p>
      <button id="yamhub-copy" style="width:100%;padding:10px;font-weight:700;background:#f3b25a;color:#1b1410;border:0;border-radius:6px;cursor:pointer">Copy snapshot</button>
      <p style="margin:8px 0 0;font-size:12px;opacity:.8">Then open Yamhub → PADEL FVR → Refresh → Paste. Read-only: nothing in PlaybyPoint was changed.</p>
      <button id="yamhub-close" style="position:absolute;top:6px;right:8px;background:none;border:0;color:#fbe9d0;font-size:18px;cursor:pointer">×</button>`;
    document.body.appendChild(box);
    box.querySelector("#yamhub-collector-status").textContent = summary;
    box.querySelector("#yamhub-close").onclick = () => box.remove();
    box.querySelector("#yamhub-copy").onclick = async () => {
      const txt = JSON.stringify(snapshot);
      try {
        await navigator.clipboard.writeText(txt);
        box.querySelector("#yamhub-copy").textContent = "Copied ✓";
      } catch (e) {
        const ta = document.createElement("textarea");
        ta.value = txt;
        box.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        box.querySelector("#yamhub-copy").textContent = "Copied ✓";
      }
    };
  }

  /* ---------------- Main ---------------- */
  window.yamhubCollect = async function yamhubCollect(opts) {
    const o = Object.assign({ days: 2, from: null, roster: true, history: false, lookbackDays: 90, maxRosterPages: 25, revenue: true, eventLinks: null }, opts || {});
    if (o.eventLinks) window.__yamhubEventLinks = o.eventLinks;
    // Staff never go on an invite list: pass padel/knowledge.players (or {ids, names}).
    if (o.knowledge) window.__yamhubStaff = staffFrom(o.knowledge);
    if (!/\/manage_bookings/.test(location.pathname)) throw new Error("Open the PlaybyPoint manager calendar first.");
    const facility = (location.pathname.match(/facilities\/([^/]+)/) || [])[1] || "";
    const from = o.from || vancouverToday();
    const dates = Array.from({ length: o.days }, (_, i) => addDays(from, i));
    const errors = [];
    const days = [];
    const matches = [];
    window.__yamhubSnapshot = null;
    window.__yamhubInbox = null;
    for (const date of dates) {
      status(`Reading calendar ${date}`);
      let d = await readDay(date);
      if (d.status !== "complete") {
        await sleep(1500);
        const retry = await readDay(date);
        if (retry.status === "complete" || (retry.status === "partial" && d.status === "failed")) d = retry;
      }
      if (d.error) errors.push(`${date}: ${d.error}`);
      days.push(d);
      for (const b of d.bookings.filter((x) => x.kind === "game_match" && /^RES/.test(x.id))) {
        status(`Reading Game Match ${date} ${b.start}`);
        const r = await readMatch(b);
        if (r.match) matches.push(r.match);
        else errors.push(r.error);
        await sleep(500);
      }
    }
    let roster;
    if (o.roster) {
      const r = await readRoster(o.lookbackDays, o.maxRosterPages);
      if (r.error) errors.push(r.error);
      roster = { retrievedAt: new Date().toISOString(), status: r.status, pagesRead: r.pagesRead, pagesTotal: r.pagesTotal, lookbackDays: o.lookbackDays, players: r.players };
      if (o.history) {
        const h = await readHistory(o.lookbackDays, r.players);
        errors.push(...h.errors);
        roster.history = { from: h.from, to: h.to, bookings: h.bookings, eventPayments: h.eventPayments, unmatchedEventPayments: h.unmatchedEventPayments, status: h.status };
      }
    }
    let revenue;
    if (o.revenue) {
      status("Reading Data Hub revenue");
      const r = await readRevenue();
      if (r.status === "failed") errors.push("Data Hub revenue did not load");
      revenue = { retrievedAt: new Date().toISOString(), monthToDate: r.monthToDate, lastMonth: r.lastMonth, basis: r.basis, status: r.status };
    }
    const gmExpected = days.reduce((n, d) => n + d.bookings.filter((b) => b.kind === "game_match").length, 0);
    const anyFailed = days.some((d) => d.status === "failed");
    const allFailed = days.every((d) => d.status === "failed") && !(roster && roster.players.length);
    const snapshot = {
      schema: 1,
      source: "playbypoint-browser",
      collector: VERSION,
      facility,
      retrievedAt: new Date().toISOString(),
      range: { from: dates[0], to: dates[dates.length - 1] },
      status: allFailed ? "failed" : anyFailed || errors.length || matches.length < gmExpected ? "partial" : "complete",
      errors,
      days,
      matches,
      roster,
      revenue,
    };
    window.__yamhubSnapshot = snapshot;
    // Ready-made inbox documents for a Claude session (Cowork) to hand the snapshot to
    // Yamhub: write each { path, data } to agents/matchmaker/inbox/<path> with db_write.
    // Parts stay under the 64 KB a single db_write may carry (agents/matchmaker/README.md).
    {
      const text = JSON.stringify(snapshot);
      const batch = `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const size = 45000;
      const parts = [];
      for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
      const createdAt = new Date().toISOString();
      window.__yamhubInbox = parts.map((s, i) => ({ path: `${batch}-${i}`, data: { kind: "inbox-part", batch, type: "pbp-snapshot", i, of: parts.length, s, createdAt, producedBy: "cowork" } }));
    }
    window.__yamhubDocs = yamhubDocs(snapshot);
    const noLink = window.__yamhubDocs["padel/games"].games.filter((g) => g.kind !== "game_match" && !g.joinLink).length;
    if (noLink) errors.push(`${noLink} event(s) without a join link: pass eventLinks (memory/padel-event-links) or add their slug`);
    await go(`#/calendar/date/${dates[0]}`);
    const summary = `${snapshot.status.toUpperCase()}: ${days.length} day(s), ${days.reduce((n, d) => n + d.bookings.length, 0)} bookings, ${matches.length}/${gmExpected} Game Matches read${roster ? `, ${roster.players.length} recent players` : ""}${revenue && revenue.monthToDate != null ? ", revenue read" : ""}. ${errors.length} issue(s).`;
    status(summary);
    overlay(snapshot, summary);
    return { status: snapshot.status, summary, errors };
  };

  /* ---------------- Who to invite (for the app's invite list) ---------------- */
  // Ranks roster players for one open game or event. Uses rating only to pick (never shown in invites).
  const DOWL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const BLOCKW = { morning: "mornings", afternoon: "afternoons", evening: "evenings", late: "late nights" };
  const minsOf = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
  const pkey = (s) => titleKey(String(s || "").replace(/\(.*?\)/g, " "));
  function bandOf(g, isStaff) {
    if (g.kind === "game_match") {
      const rs = g.players.filter((p) => p.rating != null && !isStaff(p)).map((p) => Number(p.rating));
      if (rs.length) return { lo: Math.max(...rs) - 0.5, hi: Math.min(...rs) + 0.5, hard: true };
      const m = /^([\d.]+)-([\d.]+)$/.exec(g.range || "");
      return m ? { lo: +m[1], hi: +m[2], hard: true } : null;
    }
    const t = String(g.title || "").toLowerCase();
    if (/beginner/.test(t) && /intermediate/.test(t)) return { lo: 1, hi: 3.6 };
    if (/beginner/.test(t)) return { lo: 1, hi: 3.1 };
    if (/low intermediate/.test(t)) return { lo: 2.5, hi: 3.6 };
    if (/intermediate/.test(t)) return { lo: 2.8, hi: 4.3 };
    if (/advanced|gold|pro\b|4\.5/.test(t)) return { lo: 4, hi: 7 };
    return null;
  }
  function busyAt(up, g) {
    const s = minsOf(g.start), e = g.end ? minsOf(g.end) : s + 90;
    return (up || []).some((u) => {
      if (!u.startsWith(g.date)) return false;
      const m = / (\d\d:\d\d)-(\d\d:\d\d)$/.exec(u);
      if (m) return minsOf(m[1]) < e && minsOf(m[2]) > s;
      return g.kind !== "game_match" && pkey(g.title).includes(pkey(u.slice(17)).slice(0, 18));
    });
  }
  function staffFrom(k) {
    if (k && Array.isArray(k.ids)) return { ids: k.ids, names: k.names || [] };
    const ids = [], names = [];
    for (const [id, v] of Object.entries((k && k.players) || k || {})) {
      if (!v || !v.staff || v.staff.value !== true) continue;
      ids.push(Number(id), ...(v.sameAs || []).map(Number));
      if (v.name) names.push(v.name);
    }
    return { ids, names };
  }
  window.yamhubStaff = (k) => (window.__yamhubStaff = staffFrom(k));
  function rankFor(g, players, staff, top) {
    const isStaff = (p) => staff.ids.has(Number(p.pbpId)) || staff.names.has(pkey(p.name));
    const inIds = new Set(g.players.map((p) => Number(p.pbpId))), inNames = new Set(g.players.map((p) => pkey(p.name)));
    const band = bandOf(g, isStaff), dow = new Date(g.date + "T12:00:00Z").getUTCDay(), blk = blockOf(minsOf(g.start));
    const slot = DOW[dow] + " " + blk, today = vancouverToday(), gk = pkey(g.title);
    const out = [];
    for (const p of players) {
      if (!p.pbpId || !p.phone || p.coach || isStaff(p) || inIds.has(p.pbpId) || inNames.has(pkey(p.name))) continue;
      if (busyAt(p.upcoming, g)) continue;
      const r = p.rating != null ? Number(p.rating) : null;
      let score = 0;
      const why = [];
      if (band) {
        if (r == null) { if (band.hard) continue; }
        else if (r < band.lo - 1e-6 || r > band.hi + 1e-6) { if (band.hard) continue; score -= 25; }
        else score += 8 - 8 * Math.abs(r - (band.lo + band.hi) / 2);
      }
      const h = p.habit || { slots: {}, kinds: {}, events: {} };
      const atSlot = h.slots[slot] || 0;
      const sameBlock = Object.entries(h.slots).filter(([k]) => k.endsWith(" " + blk)).reduce((a, [, c]) => a + c, 0);
      score += Math.min(atSlot * 9, 45) + Math.min(sameBlock * 2, 16);
      if (atSlot >= 2) why.push(`Usually plays ${DOWL[dow]} ${BLOCKW[blk]} (${atSlot}x)`);
      else if (sameBlock >= 3) why.push(`Often plays ${BLOCKW[blk]}`);
      let eh = 0;
      if (g.kind === "game_match") {
        const gm = h.kinds.game_match || 0;
        score += Math.min(gm * 2, 20);
        if (gm >= 3) why.push(`${gm} Game Matches`);
      } else {
        for (const [t, c] of Object.entries(h.events)) { const tk = pkey(t); if (tk && gk && (gk.includes(tk) || tk.includes(gk))) eh += c; }
        const ev = h.kinds.event || 0;
        score += Math.min(eh * 15, 45) + Math.min(ev * 3, 15);
        if (eh) why.push(eh === 1 ? "Came to this event before" : `Came to this event ${eh}x`);
        else if (ev >= 2) why.push(`Comes to events (${ev}x)`);
      }
      const ago = p.lastVisit ? Math.round((Date.parse(today) - Date.parse(p.lastVisit)) / 864e5) : null;
      if (ago != null) {
        score += ago <= 7 ? 15 : ago <= 14 ? 10 : ago <= 30 ? 5 : 0;
        why.push(ago === 0 ? "Played today" : ago === 1 ? "Played yesterday" : `Last played ${ago} days ago`);
      }
      score += Math.min((p.visits || 0) / 3, 10);
      out.push({ pbpId: p.pbpId, name: p.name, rating: r, phone: p.phone, visits: p.visits || 0, ago, came: eh, why: why.join(" · "), score: Math.round(score) });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, top);
  }
  /* ---------------- Yamhub v2 documents ---------------- */
  // padel/games and padel/roster in the format of docs/app-data.md.
  const SITE = "https://vancouver.padelfvr.ca";
  const titleKey = (t) => String(t || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  // Event title -> program slug. Takes {title: slug} or the memory text "Title -> slug; Title -> slug".
  function parseEventLinks(src) {
    const map = new Map();
    if (!src) return map;
    if (typeof src === "object") {
      for (const [t, slug] of Object.entries(src)) if (slug) map.set(titleKey(t), String(slug).replace(/^.*\/programs\//, ""));
      return map;
    }
    for (const piece of String(src).split(";")) {
      const i = piece.lastIndexOf("->");
      if (i < 0) continue;
      const left = piece.slice(0, i);
      const title = left.slice(left.lastIndexOf(": ") + 1).trim();
      const slug = (/^\s*([a-z0-9-]+)/i.exec(piece.slice(i + 2)) || [])[1];
      if (title && slug && !/\//.test(title)) map.set(titleKey(title), slug);
    }
    return map;
  }
  function eventSlug(links, title) {
    const k = titleKey(title);
    if (!k) return null;
    if (links.has(k)) return links.get(k);
    // Calendar titles are sometimes longer or shorter than the program's: take the longest program title inside it.
    let best = null;
    for (const [t, slug] of links) if (t.length >= 8 && (k.includes(t) || t.includes(k)) && (!best || t.length > best[0].length)) best = [t, slug];
    return best ? best[1] : null;
  }
  const vancouverHHMM = () =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "America/Vancouver", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  function yamhubDocs(snap, eventLinks) {
    const links = parseEventLinks(eventLinks ?? window.__yamhubEventLinks);
    const today = vancouverToday();
    const nowHHMM = vancouverHHMM();
    const games = [];
    for (const d of snap.days) {
      for (const b of d.bookings) {
        if (!["game_match", "event", "clinic", "social", "tournament", "league"].includes(b.kind) || b.status === "cancelled") continue;
        // Only what players can still join: nothing that has already started.
        if (b.date < today || (b.date === today && b.start <= nowHHMM)) continue;
        const m = b.kind === "game_match" ? snap.matches.find((x) => x.id === b.id) : null;
        const capacity = m ? m.capacity : b.capacity;
        const inCount = m ? m.players.length : b.count;
        const spotsLeft = capacity != null && inCount != null ? Math.max(0, capacity - inCount) : null;
        if (spotsLeft === 0) continue;
        games.push({
          id: b.id, kind: b.kind, title: b.title || "", date: b.date, start: b.start, end: b.end, court: b.court,
          capacity, spotsLeft,
          players: m ? m.players.map((p) => ({ pbpId: p.pbpId, name: p.name, rating: p.rating })) : [],
          range: m && m.minRating != null ? `${m.minRating}-${m.maxRating ?? 7}` : null,
          price: m && m.pricePerPlayer ? { currency: "CAD", preTax: m.pricePerPlayer, tax: m.taxPerPlayer, total: Math.round((m.pricePerPlayer + (m.taxPerPlayer || 0)) * 100) / 100 } : null,
          joinLink: b.kind === "game_match"
            ? (/^RES/.test(b.id) ? `${SITE}/game_matches/${b.id}` : null)
            : (eventSlug(links, b.title) ? `${SITE}/programs/${eventSlug(links, b.title)}` : null),
        });
      }
    }
    const now = Date.now();
    // With play history read, each game gets its best-ranked players (the app filters out anyone already asked).
    const rp = snap.roster && snap.roster.players;
    if (rp && rp.some((p) => p.habit)) {
      const st = window.__yamhubStaff || { ids: [], names: [] };
      const staff = { ids: new Set(st.ids.map(Number)), names: new Set(st.names.map(pkey)) };
      for (const g of games) g.invite = rankFor(g, rp, staff, 14);
    }
    return {
      "padel/games": { updated: now, source: "cowork", range: snap.range, games },
      "padel/roster": snap.roster ? { updated: now, lookbackDays: snap.roster.lookbackDays, history: snap.roster.history || null, players: snap.roster.players } : null,
    };
  }
  // Tools that read the page can only return ~1 KB from a script, so this puts a value into the
  // page as text, where get_page_text can read it whole (up to about 50 KB per part).
  window.yamhubShow = function yamhubShow(value, part = 0, size = 45000) {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    const parts = Math.max(1, Math.ceil(text.length / size));
    let el = document.getElementById("yamhub-out");
    if (!el) {
      el = document.createElement("article");
      el.id = "yamhub-out";
      el.style.cssText = "position:fixed;inset:auto 0 0 0;max-height:30vh;overflow:auto;background:#fff;color:#000;font:12px monospace;z-index:2147483647;padding:8px;white-space:pre-wrap;word-break:break-all";
      document.body.appendChild(el);
    }
    el.textContent = `YAMHUB PART ${part + 1} OF ${parts}\n` + text.slice(part * size, (part + 1) * size);
    return { part: part + 1, parts, length: text.length };
  };
  // Find players in the All Users report by name or email, page by page. The report's own
  // search box freezes the tab, so this never touches it. Read only. Results: window.__yamhubFound.
  window.yamhubFindPlayer = async function yamhubFindPlayer(query, opts) {
    const o = Object.assign({ maxPages: 60 }, opts || {});
    if (!/\/manage_bookings/.test(location.pathname)) throw new Error("Open the PlaybyPoint manager calendar first.");
    const words = titleKey(query).split(" ").filter(Boolean);
    if (!words.length) return "Give a name or email to look for.";
    const found = [];
    let page = 1;
    let total = null;
    for (; page <= o.maxPages; page++) {
      status(`Looking for "${query}", page ${page}`);
      await go(`#/reports/players2?order=last_visit_date_desc&page=${page}`);
      const st = await waitFor(() => {
        const el = document.querySelector(".Players2Report");
        const s = el && upState(el, (x) => x.response && x.response.meta);
        return s && !s.loading && s.response.meta.page && s.response.meta.page.current === page ? s : null;
      }, 20000);
      if (!st) break;
      total = st.response.meta.page.total;
      for (const u of st.response.data || []) {
        const hay = titleKey([u.first_name, u.last_name, u.email, u.username, u.nickname, u.display_name].filter(Boolean).join(" "));
        if (words.every((w) => hay.includes(w))) {
          found.push({ pbpId: Number(u.id), name: `${u.first_name || ""} ${u.last_name || ""}`.trim(), lastVisit: u.last_visit_date ? String(u.last_visit_date).slice(0, 10) : null, coach: !!u.teacher });
        }
      }
      if (page >= total) break;
      await sleep(500);
    }
    window.__yamhubFound = found;
    const read = Math.min(page, total ?? page, o.maxPages);
    const done = total != null && read >= total;
    status(`Found ${found.length} for "${query}"`);
    return `${found.length} match(es) for "${query}" in ${read}${total ? ` of ${total}` : ""} pages${done ? "" : " (not all pages read: raise maxPages)"}: ${found.slice(0, 5).map((f) => `${f.name} #${f.pbpId}`).join(", ")}`;
  };
  window.yamhubHide = () => document.getElementById("yamhub-out")?.remove();
  window.yamhubDocs = yamhubDocs;

  status("Collector loaded");
})();
