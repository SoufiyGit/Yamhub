# Yamhub v2: plan

*Draft 2026-12-16, from the owner's answers. Replaces brain-os (v1).*

## Rule for v2
Performance over looks. Every screen and every agent must save Yus time. Plain UI, no art, no animation.
v1 stalled because the visuals ate the time. v2 does not repeat that.

## Where things run
| Place | What runs there | Why |
|---|---|---|
| **Home desktop** (Claude desktop app + Chrome, always on) | Anything that needs PlaybyPoint, WhatsApp Web or Sports Session Planner | Those have no API; they are only reachable through the signed-in Chrome |
| **Claude app** (chat) | Talking to the agents: "note this down", "fill tonight's 7pm", "what's on today" | Owner's choice: no separate phone number |
| **Yamhub v2 app** (a private Claude artifact: a simple web page inside Claude) | Today view, PlaybyPoint-style calendar, notes and reminders, morning brief | One place to look, opens from the Claude app on phone or Mac |
| **cfc-website** (Vercel + Supabase + Twilio, already built) | CFC leads, parent texting, invoices | The CRM already exists; v2 adds agents to it, it does not rebuild it |

## Agents
### PADEL FVR (first priority: frees the most time)
1. **Match Filler.** Reads open Game Matches and player history in PlaybyPoint. Picks who is most likely to join (history, rating within 0.5 for the whole group, staff only as a fallback; rules carried over from brain-os `docs/padel/`). Sends invites on WhatsApp in Yus's own style, learned from past WhatsApp chats. Players register themselves from the match link. The agent sends; it does not handle replies.
2. **Event Filler.** Same, for clinics, socials, tournaments and leagues. Everyone in the club can be invited; history decides who is asked first.
   - Runs on a schedule from the home desktop (day before, morning, a few hours before, final call), plus on demand from chat.

### City Futsal Club
3. **Parent & Lead replies.** Answers parent texts in Yus's voice, learned from the Twilio history. Handles schedules, locations, age groups and free-trial booking. Anything about money, discounts, complaints or injuries goes to Yus. **Check-in mode first:** Yus approves each reply until he trusts it. Builds on the CRM's existing lead sequence and VA workspace. Payments stay e-transfer for now.
4. **Session Planner.** 1-hour sessions: drills with their progressions and timings, ending with 25 minutes of game time. Learns from the plans in Sports Session Planner (home desktop Chrome).
5. **Social & Video** (later). Cuts session clips to a set style (vertical, captions, music, text), writes captions, prepares posts.

### Personal
6. **Yamhub v2 app + morning brief.** Calendar laid out like PlaybyPoint's day view. Notes and reminders added from chat. Every morning: shifts, matches and events that need filling, CFC sessions today, unpaid invoices, parents to remind, open notes.

## Build order
1. **Yamhub v2 app** (calendar, notes, morning brief). Built from the cloud, no desktop needed.
2. **Match Filler, then Event Filler.** Needs a Claude session on the home desktop. First run reads WhatsApp and PlaybyPoint to learn tone and history; a test round sends only to Yus; then live.
3. **CFC parent replies** in check-in mode.
4. **Session Planner.**
5. **Social & Video.**

## Risks the owner accepted or must decide
- **WhatsApp Web sending:** automated sending through WhatsApp Web is against WhatsApp's terms. The number can be restricted or banned, and with it its groups. Mitigations: human pace, personal messages, small batches, only club players, stop at the first warning. Safer later: WhatsApp Business API on a club number.
- **Home desktop must stay on** with Claude and Chrome open. If it is off, the PADEL agents pause; the app and CFC work keep going.
- **Kids on social media:** posting children needs parental consent (check the waiver) before the Social agent posts anything.

## brain-os (v1)
Retired. Kept as a read-only archive, not deleted: its PADEL rules (`docs/padel/`) and matchmaking engine (`src/padel/engine.ts`) are reused in v2.

## Status
- **2026-12-16: Yamhub v2 app live** (private): https://claude.ai/artifact/YZvk83B4KCUMRZ3RpBk3tX. Data format: `docs/app-data.md`.
- **2026-12-16: morning brief scheduled**, daily 6:41 am Vancouver (scheduled task "Yamhub morning brief", fresh session each day, push notification on finish). Test run passed: it read the app data and saved `briefs/<date>`. Gmail is not attached to the task yet; the owner adds it at https://claude.ai/code/routines/trig_012kBpytSRg1jJ6d3jZeGhtr.
- **2026-12-16: PADEL Match Filler built for Cowork** (`agents/padel/AGENT.md`): collector v2, in-page planner and send gate, state in the app. Cowork's first learning run read PlaybyPoint and WhatsApp and filled memory with Yus's invite style. Staff list saved (`padel/knowledge`). First test (3 TEST invites to Yus only) is queued as a handoff, not run yet.
- **2026-12-16: day-to-day work moves to Cowork.** Cowork runs the agents and talks with Yus; Code builds and fixes code. Full handover: app `handoff/code-2026-12-16-transfer`. Open items, in order: first test → Cowork schedule + confirm send limits → Event Filler → CFC replies → session planner → social/video. Gmail still to be attached to the morning brief.
- **2026-12-16: CFC order changed by Yus:** session planner first (few parents texting now), lead and parent replies once ad spend goes up. A combined WhatsApp + Twilio parent inbox and a CFC dashboard are later projects.
- **2026-12-16: CFC Session Planner built.** App CFC tab drafts 1-hour plans per class (`plans/*`, classes in `cfc/groups` from the CRM). Runbook `agents/cfc/AGENT.md`. Learning from Sports Session Planner waits for Yus to sign in on the Windows Chrome.
