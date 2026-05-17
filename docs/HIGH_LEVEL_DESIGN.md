# Workplace D&D — High-Level Design

## What this is

A collaborative AI-DM tabletop RPG that runs **entirely inside Notion**, with a Notion Worker as the only backend and Claude as the content engine. Players bring in real workspace pages (incident retros, employee profiles, project plans), the worker turns them into a fantasy-but-grounded quest with stat-based dice checks, and turns play out in the page body of a Notion database row.

No frontend code. No hosted backend beyond the Notion Worker runtime. State lives on the Notion row itself.

## Goal & constraints

- **Goal:** A turn-based RPG where every concrete artifact (the quest, the character sheets, the dice math, the recap) is generated from real workspace documents, with the game surface being the same Notion page players are already used to.
- **Constraints we deliberately accepted:**
  - No frontend, no separate server. The Notion Worker + Notion's own UI is the entire system.
  - State is stored on the Notion row's properties (JSON in `rich_text` fields). Notion is the database.
  - Real-time UI updates rely on Notion's native collab — we don't push.
  - Buttons must be created in the Notion UI (the API can read button blocks/properties but cannot configure their webhook actions).

## Architecture

```
┌─────────────────────────────────────────────────────┐
│  Notion (UI + storage + collab + auth)              │
│  ├─ Parent page: "Workplace D&D — Hackathon Demo"   │
│  ├─ Source pages (Sev-1 retro, Alice Chen, ...)     │
│  └─ Campaigns DB                                    │
│     └─ Row = one campaign                           │
│        ├─ Properties (config + state + buttons)     │
│        └─ Page body (intro + per-turn narrative)    │
└─────────────────────────┬───────────────────────────┘
                          │ HTTP POST  (Notion button → webhook)
                          ▼
┌─────────────────────────────────────────────────────┐
│  Workplace-D&D Worker (@notionhq/workers)           │
│  ├─ Tool:    startCampaign                          │
│  └─ Webhooks:                                       │
│     ├─ startCampaignWebhook                         │
│     ├─ submitAsPlayer1, 2, 3, 4                     │
│     ├─ submitAction (legacy curl path)              │
│     └─ endSession                                   │
└────────┬───────────────────────────┬────────────────┘
         │                           │
         ▼                           ▼
   Notion REST API           Anthropic Claude API
   (pages, blocks)           (3 system prompts)
```

The worker is a stateless glue layer. Every webhook handler:
1. Loads the campaign row (Notion API)
2. Loads/parses state from the row's JSON properties
3. Calls Claude with the appropriate prompt
4. Writes the result back to the row (block appends + property updates)

## Key design decisions

### 1. Buttons live as DB *properties*, not body blocks

Originally buttons were created in each row's page body. This broke down repeatedly:
- Notion's API returns button blocks as `type: "unsupported"`, making them invisible to automation scripts.
- Buttons are easily deleted by accident (reset scripts, manual page wipes).
- Adding buttons to every new row is repetitive UX.

**Decision:** Move all 6 buttons (`StartCampaign`, `SubmitAsPlayer1`–`4`, `EndSession`) to **Button-type properties on the Campaigns DB schema**. Configured once, every row inherits them automatically, and they appear in the property panel directly next to their matching input field (`ActionPlayerN`).

**Trade-off:** Notion's public API can't configure the Send-Webhook target URL on a button property — that step is manual UI work. But it's a one-time-per-button operation that survives forever.

### 2. Positional player slots (`player1`, `player2`, ...) instead of named characters

Earlier iterations hard-coded character ids as `alice` and `bob`, then sprouted `priya`, `marcus`, `jamie` for a second campaign — every new character meant a new webhook.

**Decision:** The DB has 4 generic player slots. The character at `Player1` (whoever they are by name) always gets characterId `"player1"` and is operated by the `SubmitAsPlayer1` button. The same 6 buttons work for every campaign, with any cast of 1–4 characters.

The generator prompt is told the positional roles via `role="player1"` / `role="scenario"` tags on the source blob; it returns characters whose `id` matches the slot.

### 3. Per-player input fields, never a shared field

Initial UX had one `Action` field shared by both players + two Submit buttons. Players accidentally submitted on the wrong character's turn constantly.

**Decision:** Each player has their own `ActionPlayerN` field, and `SubmitAsPlayerN` only reads that one field. Cross-talk is structurally impossible — there's no shared field to mis-submit from.

### 4. Two-phase narration with deterministic dice rolls

The DM prompt asks Claude to write the *setup* of a narrative beat, optionally declare a stat check (with target DC), and pre-write *both* a success continuation and a failure continuation. The worker rolls a real `d20 + (stat - 10)` and picks which continuation to splice in.

**Decision:** Keep Claude out of the random-number business. The dice are deterministic JavaScript; only the prose is generative. This makes the game feel rules-y rather than improvisational.

### 5. State JSON on the row

`CharacterSheetsJSON` and `NarrativeLogJSON` are stringified JSON in `rich_text` properties on the row. There's no external database. Rich-text fields cap at 2000 chars per segment, so the worker chunks long JSON across multiple text segments and re-joins on read.

**Decision:** Use Notion as the database. It costs us some marshalling code (the `chunkRichText`/`plainText` helpers) but eliminates an entire infrastructure layer.

### 6. Reset preserves config; one-shot scripts handle schema

Two non-overlapping ideas of "reset":
- **State reset** (`scripts/reset-campaign.ts`): wipes body blocks + state properties on a single row. Preserves `Player1..4`/`ScenarioSource` because those are *config*, not state.
- **Schema migration** (`scripts/migrate-to-player-slots.ts`): adds new properties to the DB. Idempotent; safe to re-run.

This means a campaign can be quickly restarted from scratch without re-attaching character pages.

## State model

For any campaign row, the truth is in three places:

| Property | Type | Role |
|---|---|---|
| `Status` | select | Lifecycle: `Setup` → `Playing` → `Ended` |
| `Player1..4`, `ScenarioSource` | rich_text | Config — page @-mentions, set by GM |
| `ActionPlayer1..4` | rich_text | Volatile input — set by player, cleared after each submit |
| `CharacterSheetsJSON` | rich_text | Generated state — JSON, set on Start, read each turn |
| `NarrativeLogJSON` | rich_text | Generated state — JSON of all turns, appended each turn |
| Page body | blocks | Player-visible narrative; appended-only |

Note the page body is *only* an append-only log of what was generated; it's never the source of truth. If you wipe the body, the campaign state survives in JSON.

## Trade-offs and known limitations

- **No idempotency on webhooks.** A double-clicked Submit button could produce two turn blocks. Notion sends a `deliveryId` we could dedupe on but currently don't.
- **Concurrent submits race.** Both players submitting at the same instant would both read the old `NarrativeLogJSON` and one would clobber the other's append. Acceptable for turn-based play, worth knowing.
- **Notion real-time can lag** — especially on the desktop app. Players might wait 5–10s to see a turn block appear after Submit.
- **Recap markdown→Notion conversion is naive.** Only paragraphs, headings, and bullets are recognized; inline formatting and nested lists flatten.
- **Manual button-URL wiring.** The Notion API can't configure a button property's webhook target. The 6 button URLs must be pasted into the property settings by hand, once per worker deploy that changes a URL.
- **Notion API hides button blocks** as `type: "unsupported"` — which is why we moved away from body buttons.

## Related documents

- `docs/LOW_LEVEL_DESIGN.md` — file-by-file map, schema details, command cookbook, gotchas
- `SETUP.md` — original step-by-step setup instructions (some sections outdated, superseded by LLD)
- `.agents/INSTRUCTIONS.md` (= `CLAUDE.md`) — Notion Workers SDK reference for any agent working in this repo
