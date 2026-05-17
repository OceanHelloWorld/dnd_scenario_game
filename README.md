# Workplace D&D

**A collaborative AI-DM tabletop RPG built on the Notion Developer Platform.**

Built for the Notion Developer Platform Hackathon — May 16–17, 2026.

Players bring in real Notion pages from their workspace — incident retrospectives, employee profiles, sales decks, wedding planning docs — and the worker turns them into a fantasy-but-grounded quest where the workplace material *becomes* the game's reality. Stats are extracted from your real strengths and weaknesses. The quest is rooted in a real document. Cathartic. Slightly absurd. Plays out turn-by-turn in a shared live-collab Notion page.

## How it works

```
[Player workflow]
  1. Create a row in the Campaigns database in Notion.
  2. @-mention 3+ source pages in the row's "Sources" property:
       — one scenario seed (e.g., a sev-1 retro, a fundraising plan)
       — one page per character (employee profiles, diaries, resumes)
  3. Click the "Start Campaign" button on the row.

[Worker workflow — startCampaign tool]
  → Reads the @-mentioned pages via the Notion API
  → Sends them to Claude with a campaign-generator prompt
  → Receives structured JSON: quest hook, setting, win condition,
     2 character sheets with workplace-flavored stats
  → Writes the intro + character cards into the row's page body
  → Marks the row Status = Playing

[Play loop]
  1. Player types their character's action in the Action property.
  2. Player clicks "Submit as Alice" or "Submit as Bob".
  3. The button POSTs to the submitAction webhook.
  4. Worker loads the campaign state, sends to Claude with the DM prompt.
  5. Claude returns { needsCheck, stat, target, narrative, success/failureNarrative }.
  6. If a stat check is needed, the worker rolls d20 + (stat - 10) vs the target.
  7. Worker appends the narrative + roll result as new blocks on the page.
  8. Worker clears the Action property — ready for the next turn.

[Wrap-up — endSession webhook]
  → Player clicks "End Session"
  → Worker generates a "Previously on..." markdown recap via Claude
  → Worker creates a child page with the recap blocks
  → Status flips to Ended
```

## Notion primitives used

| Primitive | How |
|---|---|
| **Worker tool** | `startCampaign` is invoked by a Custom Agent or `ntn workers exec` |
| **Worker webhooks** | `submitAction` and `endSession` are HTTP endpoints called by button blocks |
| **Button blocks with Send webhook action** | The campaign DB row template carries 4 buttons; each one POSTs to the worker with `{{page.id}}` as the campaign ID |
| **Rich-text with @-mentions** | The `Sources` property — players pick any page in the workspace by `@`-mentioning it; the worker parses `mention.page.id` from the rich-text array |
| **Notion as the live UI** | Real-time collaboration on the Campaign row's page body is the entire frontend |
| **`@notionhq/client` SDK in workers** | Used for `pages.retrieve`, `blocks.children.list`, `blocks.children.append`, `pages.create`, `pages.update` |

No frontend code. No backend hosting. ~300 lines of TypeScript and a Notion workspace.

## File layout

```
src/
  index.ts        # worker capabilities (startCampaign tool + submitAction/endSession webhooks)
  anthropic.ts    # Claude API client + JSON-fence parser
  notion.ts       # mention parsing, markdown rendering of source pages, campaign-row helpers
  prompts.ts      # three system prompts: generator, DM-turn, recap
  types.ts        # shared types (Quest, Character, Turn, CampaignState)
```

## Setup

Full step-by-step in [SETUP.md](./SETUP.md). Summary:

1. Create an internal integration at https://www.notion.so/profile/integrations/internal
2. Create the parent page, source pages, and Campaign DB (template provided in SETUP.md)
3. Share the parent page with the integration
4. `npm install`
5. `cp .env.example .env` and fill in your Notion + Anthropic keys
6. `ntn workers deploy` — get your webhook URLs from `ntn workers webhooks list`
7. `ntn workers env push` — upload `.env` to the deployed worker
8. Paste the webhook URLs into the buttons on the Campaign DB row template

## Try it locally without deploying

```bash
ntn workers exec startCampaign --local -d '{"campaignId":"<your-row-page-id>"}'
```

Webhooks need to be triggered via button clicks against the deployed worker.

## License

MIT
