# Privacy, security and operational safeguards (PADEL FVR)

## Authorization
- **[OWNER 2026-12-14]** The owner directed a read-only inspection with his manager account.
- **[UNKNOWN]** Written confirmation that the employer or business owner allows Yamhub (an AI tool) to read customer data. The owner should confirm this before any player data is stored.
- The owner's manager access is **not** blanket permission to export, store or redistribute customer or staff data.

## Rules for every future PADEL FVR capability
1. **Minimize data.**
   - Store only what matching needs: PlaybyPoint ID, display name, rating, consented contact channel, availability, consent, participation summaries.
   - Never copy payment data, full sales ledgers, phone numbers of non-consenting players, or chats.
2. **Location.**
   - Player data lives only in an approved private store (to be chosen; not GitHub, not project docs, not Claude memory).
   - Git keeps code, rules and aggregates only.
3. **Separation.** PADEL FVR data is never readable by the Personal or CFC worlds or agents.
4. **Consent.**
   - Invitations only to players who opted in for that channel, purpose and frequency.
   - WhatsApp community membership is not consent to private messages.
   - Opt-outs take effect immediately and are kept as a suppression list.
5. **Human approval.**
   - Every outbound message and every booking action needs owner (or delegated staff) approval until a narrower rule is approved in writing.
   - No automatic registration, payment or cancellation.
6. **Audit.** Every invitation, proposal, approval, message and booking action is logged: who, what, when, source.
7. **Correction and retention.**
   - Every fact has a source and date. Owner notes are reviewed after a set period (proposed: 90 days).
   - Players can ask to see, correct or delete their data.
   - Inactive records are deleted after a retention period the owner sets.
8. **Staff.** Staff ratings and availability are used only for the fallback recommendation, and never shared with players.
9. **Credentials.**
   - Never ask for or store passwords, codes or session tokens.
   - Browser access uses the owner's own signed-in session, with the owner present.
10. **Screenshots.** Only redacted (names, emails, phones blacked out) or settings screens with no personal data may be kept.

## What this discovery stored
- **In Git:** aggregate counts, setting values and screen structure only. No names, emails, phone numbers or revenue figures.
- **Redacted screenshots:** a calendar with names blacked out, and the Reports menu.
- **Browser:** counts were computed inside the browser page; the per-player rows were never saved.
