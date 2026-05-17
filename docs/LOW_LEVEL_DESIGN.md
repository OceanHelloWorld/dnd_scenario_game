# Workplace D&D — Low-Level Design

Reference doc for fast onboarding into the project (human or LLM). For the "why" behind these choices, see `docs/HIGH_LEVEL_DESIGN.md`.

## TL;DR for a fresh context

- Worker code lives in `src/` (TypeScript, `@notionhq/workers` SDK). Built with `npm run build`, type-checked with `npm run check`, deployed with `ntn workers deploy`.
- The game runs on a single Notion database called **Campaigns** (DB id `4fa6e314-c833-4731-9f36-008da47cdfd1`, data source id `daff19f7-30fa-4601-b1e4-45a6d228c766`).
- Each row in the DB is one campaign. Configuration, state, and the player-facing surface all live on that row.
- Six button properties on the DB fire six worker webhooks. The worker reads/writes the row.

## Notion DB schema (current, post-migration)

| Property | Type | Set by | Read by | Notes |
|---|---|---|---|---|
| `Name` | title | GM | UI display | The campaign's title; shown in recap header |
| `Status` | select | Worker | All handlers (`Setup` gate, `Playing` gate) | Values: `Setup` (default), `Playing` (after Start), `Ended` (after End) |
| `ScenarioSource` | rich_text | GM | `startCampaignFlow` | @-mention the scenario page (e.g. Sev-1 retro) |
| `Player1` ... `Player4` | rich_text | GM | `startCampaignFlow` | @-mention character pages, one per slot. Unfilled slots → fewer characters. |
| `ActionPlayer1` ... `ActionPlayer4` | rich_text | Player | `submitAsPlayerN` | Per-player move input; cleared after each submit |
| `CharacterSheetsJSON` | rich_text | Worker (`startCampaignFlow`) | Worker (all submit/end handlers) | Stringified `CampaignState`. Chunked across rich-text segments if >2000 chars. |
| `NarrativeLogJSON` | rich_text | Worker (each submit) | Worker (`submitActionFlow`, `endSession`) | Stringified `Turn[]`. Appended every turn. |
| `StartCampaign` | button | GM clicks | `startCampaignWebhook` | Fires once to generate the campaign |
| `SubmitAsPlayer1` ... `SubmitAsPlayer4` | button | Player clicks | `submitAsPlayerN` webhook | Each reads its matching `ActionPlayerN` |
| `EndSession` | button | GM clicks | `endSession` webhook | Generates the recap child page |

**Removed (legacy from earlier 2-player Alice/Bob design):** `ActionAlice`, `ActionBob`, `Sources`. The code has a fallback path that reads `Sources` if the new fields are empty, but on any post-migration row the new fields take priority.

**Kept but not used by buttons:** `Action` (rich_text). Read only by the legacy `submitAction` webhook (curl/exec path). Safe to delete if curl testing isn't needed.

## Webhook capabilities

Run `ntn workers webhooks list` to see live URLs. The names below map to handlers in `src/index.ts`.

| Capability | Type | Purpose | Reads from row | Writes to row |
|---|---|---|---|---|
| `startCampaign` | Tool | `ntn workers exec startCampaign --local -d '{"campaignId":"<id>"}'` | `ScenarioSource`, `Player1..4` (or legacy `Sources`) | Body intro blocks, `Status=Playing`, `CharacterSheetsJSON`, `NarrativeLogJSON=[]` |
| `startCampaignWebhook` | Webhook | Button-fired version of the tool | same | same |
| `submitAsPlayer1`–`4` | Webhook | One per player slot. Reads its matching `ActionPlayerN`, runs a DM turn as `playerN`. | `ActionPlayerN`, `CharacterSheetsJSON`, `NarrativeLogJSON` | Turn block in body, cleared `ActionPlayerN`, updated `NarrativeLogJSON` |
| `submitAction` | Webhook | Legacy curl path. Expects `{campaignId, characterId}` in body. | `Action`, state JSON | same as above but reads `Action` |
| `endSession` | Webhook | Generate "Previously on…" recap as a child page. | `CharacterSheetsJSON`, `NarrativeLogJSON` | Child page with recap blocks, `Status=Ended` |

### Webhook payload shape (May 2026 Notion button format)

Notion buttons POST this shape:
```json
{
  "source": { "type": "automation", "automation_id": "...", "event_id": "...", "user_id": "...", "attempt": 1 },
  "data": {
    "object": "page",
    "id": "<row page id>",          // ← campaignId is here
    "properties": { ... },           // only includes ticked checkboxes from Content
    "url": "...", "parent": { ... }, ...
  }
}
```

The helper `extractCampaignId(body)` in `src/index.ts` reads `body.data.id` for the new shape and falls back to `body.campaignId` for the legacy curl path.

## Code map

```
src/
  index.ts        # Worker entry. Tool + 6 webhooks + flow helpers.
  notion.ts       # Notion API helpers: parse row, update row, fetch page as markdown,
                  # append narrative/turn blocks, write campaign intro.
  anthropic.ts    # Claude SDK wrapper + JSON-fence stripper.
  prompts.ts      # 3 system prompts: CAMPAIGN_GENERATOR_SYSTEM, DM_TURN_SYSTEM, RECAP_SYSTEM.
  types.ts        # Shared types: Stat, Character, Quest, Turn, CampaignState.

scripts/                                 # one-shot operational scripts (run via npx tsx)
  verify-setup.ts                        # token + share-permission + Anthropic auth sanity checks
  migrate-to-player-slots.ts             # adds Player1..4 + ScenarioSource + ActionPlayer1..4 to DB schema (idempotent)
  add-character-actions.ts               # adds legacy ActionAlice/Bob — superseded by migrate script
  reset-campaign.ts                      # wipes a row's body + state, keeps Player config
  cleanup-parent-page.ts                 # archives junk blocks on parent page, appends fresh intro
  inspect-recent-page.ts                 # diagnostic: dump the most-recently edited page

docs/
  HIGH_LEVEL_DESIGN.md   # this project's HLD
  LOW_LEVEL_DESIGN.md    # this file
```

## State shapes (TypeScript)

```ts
// types.ts
export type Stat = { name: string; value: number; flavor: string };

export type Character = {
  id: string;            // "player1" | "player2" | "player3" | "player4"
  name: string;          // display name from source page (e.g. "Alice Chen")
  role: string;          // job, framed as a fantasy class
  emoji: string;
  stats: Stat[];
  backstory: string;
  sourcePageId?: string;
};

export type Quest = {
  hook: string;
  setting: string;
  winCondition: string;
  acts: string[];
};

export type Turn = {
  turnNumber: number;
  characterId: string;   // "playerN"
  action: string;
  narrative: string;
  statCheck?: { stat: string; target: number; roll: number; success: boolean };
};

export type CampaignState = {
  quest: Quest;
  characters: Character[];   // ordered by slot; index 0 = player1, etc.
};
```

`CharacterSheetsJSON` on the row stores a serialized `CampaignState`.  
`NarrativeLogJSON` on the row stores a serialized `Turn[]`.

## End-to-end flow

### Start a new campaign

1. GM fills row properties: `Name`, `ScenarioSource` (@-mention), `Player1`/`Player2`/optional `Player3`/`Player4` (@-mentions), `Status=Setup`.
2. GM clicks `StartCampaign` button (or runs `ntn workers exec startCampaign --local -d '{"campaignId":"<row id>"}'`).
3. `startCampaignFlow` in `src/index.ts`:
   - Refuses if `Status` is already `Playing`/`Ended` (writes a 🛑 DM block).
   - Extracts page IDs from `ScenarioSource` and `Player1..4` rich-text.
   - Falls back to legacy `Sources` if the new fields are empty.
   - Fetches each source page as markdown via `fetchPageAsMarkdown`.
   - Builds a labeled source blob: `<source role="scenario" title="...">...</source>` per source.
   - Calls Claude with `CAMPAIGN_GENERATOR_SYSTEM` + the source blob + instructions for `playerN` ids.
   - Parses the JSON response into `CampaignState`.
   - Calls `writeCampaignIntro` which appends: quest callout, setting quote, objective callout, "How to play" toggle, party heading, one character card per character, "▶ Take your turn" header + one callout per character, "📜 The Story" header.
   - Updates row: `Status=Playing`, `CharacterSheetsJSON=<state>`, `NarrativeLogJSON=[]`.

### Take a turn

1. Player N types in `ActionPlayerN` property.
2. Player N clicks `SubmitAsPlayerN` button.
3. Notion fires `submitAsPlayerN` webhook.
4. Handler calls `submitActionFlow(notion, campaignId, "playerN", "actionPlayerN")`:
   - Refuses if `Status != "Playing"` (visible DM block).
   - Reads `row.actionPlayers[N-1]`; if empty, writes "No action provided in ActionPlayerN" DM block.
   - Looks up character by id `"playerN"` in `CharacterSheetsJSON`; if missing, writes a diagnostic DM block listing actual ids.
   - Calls Claude with `DM_TURN_SYSTEM` + a turn prompt (quest summary, all character sheets, last 6 turns, current action).
   - Parses response: `{needsCheck, stat, target, narrative, successNarrative, failureNarrative}`.
   - If `needsCheck`: rolls `d20 + (stat.value - 10)` vs `target`, splices in `successNarrative` or `failureNarrative`.
   - Appends a `Turn` to log, calls `appendTurnBlocks` (divider + heading + action quote + dice-roll callout + DM paragraphs).
   - Updates row: clears `ActionPlayerN`, writes updated `NarrativeLogJSON`.

### End a session

1. GM clicks `EndSession` button.
2. `endSession` webhook → builds a recap prompt (campaign name, quest, characters, full turn log) → calls Claude with `RECAP_SYSTEM` → naive markdown→block parser → creates a child page titled "Previously on \<name\>" → sets `Status=Ended`.

## Manual-only steps (cannot be automated)

The Notion API has hard limits here. These three things require UI work.

### 1. Create the 6 button properties on the Campaigns DB

The API can list and read button properties but cannot create them (validation_error: `body.properties.X.button` is not an accepted property type at the data sources `update` endpoint). Do this in the UI:

1. Open the parent page → Campaigns DB → click `⋯` next to the DB name → **Properties** → **+ Add property** → choose **Button**.
2. Repeat 6 times, naming them: `StartCampaign`, `SubmitAsPlayer1`, `SubmitAsPlayer2`, `SubmitAsPlayer3`, `SubmitAsPlayer4`, `EndSession`.

### 2. Wire each button's Send-Webhook URL

The API exposes button-property *types* but not their *actions*. For each of the 6 buttons:

1. Click the button property in any row's property panel → **Edit** (gear icon).
2. **+ Add action** → **Send webhook**.
3. Paste the matching URL from `ntn workers webhooks list`.
4. Under **Content**, tick at least **Name** (the page id rides along automatically regardless).
5. Done.

Mapping:
- `StartCampaign` → `startCampaignWebhook` URL
- `SubmitAsPlayer1` → `submitAsPlayer1` URL
- `SubmitAsPlayer2` → `submitAsPlayer2` URL
- `SubmitAsPlayer3` → `submitAsPlayer3` URL
- `SubmitAsPlayer4` → `submitAsPlayer4` URL
- `EndSession` → `endSession` URL

### 3. (Optional) Reorder properties for a clean panel

Open any row → click `⋮⋮` next to a property name → drag, or **Hide in view** for `Action`, `CharacterSheetsJSON`, `NarrativeLogJSON`. Suggested final order:

```
Name
Status
ScenarioSource
Player1   →   ActionPlayer1   →   SubmitAsPlayer1
Player2   →   ActionPlayer2   →   SubmitAsPlayer2
Player3   →   ActionPlayer3   →   SubmitAsPlayer3
Player4   →   ActionPlayer4   →   SubmitAsPlayer4
StartCampaign     EndSession
(hidden) Action, CharacterSheetsJSON, NarrativeLogJSON
```

## Scripts cookbook

All scripts read `.env` from the project root automatically. Run from `/Users/ocean/Desktop/practiceDev/notion/workplace-dnd`.

```bash
# Verify setup (tokens, shares, Anthropic)
npx tsx scripts/verify-setup.ts

# One-time: add new player-slot properties to the DB
npx tsx scripts/migrate-to-player-slots.ts

# Tidy the parent page (archives junk, appends fresh intro structure)
npx tsx scripts/cleanup-parent-page.ts

# Reset a single campaign row (wipes body + state, preserves Player config)
npx tsx scripts/reset-campaign.ts <campaign-row-id>
# default if omitted: 362f0dd2-6dc1-81f8-afc4-ca9cee21bd9c (The Outage of Q3)

# Diagnostic: dump the most recently edited visible page
npx tsx scripts/inspect-recent-page.ts
```

Worker management:
```bash
ntn workers deploy            # build + upload
ntn workers env push          # push .env vars to deployed worker
ntn workers webhooks list     # show all webhook URLs
ntn workers runs list         # show recent webhook fires
ntn workers runs logs <id>    # detailed logs for one run (handlers console.log raw payloads)
```

Tail latest run quickly:
```bash
ntn workers runs list --plain | head -n1 | cut -f1 | xargs -I{} ntn workers runs logs {}
```

## Reading hot paths

If debugging a turn that "did nothing":
1. `ntn workers runs list --plain | head -n5` — check the latest 5 fires; expect ~5–10s duration for a real turn. <3s = an early-exit branch.
2. `ntn workers runs logs <id>` — the handler logs the raw webhook body, so you'll see exactly what Notion sent. If `body.data.id` is missing, the button's URL is wrong.
3. Look in the row's page body for any 🛑 DM block. They explain visible failure modes (wrong status, empty action, character id mismatch).

## Known gotchas (the things that bit us)

- **Button blocks in page body return as `type: "unsupported"`** via the API. Don't trust scripts that filter on `type === "button"` to preserve them — they won't. (This is why we moved buttons to DB properties.)
- **DB-property buttons can't be created via API.** Must be manual UI.
- **Webhook URL config can't be set via API.** Must be manual UI per button.
- **Notion property names with special characters or spaces** break dot-access in TS — keep names plain camelCase (e.g. `ActionPlayer1`, not `Action (Player 1)`).
- **Notion has a 2000-char limit per `rich_text` text segment.** The `chunkRichText` helper in `notion.ts` chops long JSON across multiple segments and `plainText` re-joins on read. Don't bypass these helpers.
- **Concurrent submits race on `NarrativeLogJSON`** — both handlers read old log, one's append overwrites the other's. Turn-based play makes this rare; not currently mitigated.
- **The recap markdown→Notion conversion is paragraph-split only.** Inline bold/italic flatten, nested lists become single-level.
- **The legacy `submitAction` webhook expects `{campaignId, characterId}` in the body** — Notion's button UI can't construct this payload anymore, so it's only reachable via `curl` or `ntn workers exec`. Kept for terminal testing.
- **Notion's API for databases uses "data sources" now** (post-Aug 2024). All schema edits go through `notion.dataSources.update({ data_source_id: ... })`, not the legacy `databases.update`.
- **The deployed worker keeps stale webhook capabilities** until redeployed. If you rename a webhook in code, the old name's URL keeps working until `ntn workers deploy`. Use `ntn workers webhooks list` to see the live set.
- **`ntn workers deploy` doesn't reset sync state**, but we have no syncs in this project so it doesn't matter here.

## Key IDs (cheat sheet)

```
Workspace integration name: Hackathon (or workplace-dnd)
Parent page:                362f0dd2-6dc1-81fc-b18e-cda136375b63
Campaigns DB:               4fa6e314-c833-4731-9f36-008da47cdfd1
Campaigns data source:      daff19f7-30fa-4601-b1e4-45a6d228c766
Sample row "Outage of Q3":  362f0dd2-6dc1-81f8-afc4-ca9cee21bd9c
Source pages:
  Sev-1 Retrospective:      362f0dd2-6dc1-811d-a584-e7197fdab969
  Alice Chen:               362f0dd2-6dc1-813c-a475-ee90ef061325
  Bob Patel:                362f0dd2-6dc1-81ef-96a6-e8d5ea78ff65
  Priya Sharma:             363f0dd2-6dc1-8181-9182-ce671e47af95
  Marcus Lee:               363f0dd2-6dc1-816f-87fb-c67890702471
  Jamie Okonkwo:            363f0dd2-6dc1-812b-a56c-d09eafceb925
```

Webhook URLs are secret-bearing — get them fresh from `ntn workers webhooks list` after each redeploy. Don't paste them into the repo.

## Environment

`.env` (at project root, gitignored):
```
NOTION_API_TOKEN=ntn_...        # from workspace integration "Hackathon"
ANTHROPIC_API_KEY=sk-ant-...
```

Push to the deployed worker with `ntn workers env push`. Local scripts read `.env` directly via the `loadEnv()` helper inlined in each script.
