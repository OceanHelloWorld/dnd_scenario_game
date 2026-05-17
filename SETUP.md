# Setup — Workplace D&D

## ✅ What's already been created in your Notion workspace

I seeded the mock content via `ntn api`. Open them and verify they look right:

| Item | Notion URL |
|---|---|
| **Parent page**: `Workplace D&D — Hackathon Demo` | https://www.notion.so/Workplace-D-D-Hackathon-Demo-362f0dd26dc181fcb18ecda136375b63 |
| Source: `Sev-1 Retrospective: Production DB Meltdown` | https://www.notion.so/362f0dd26dc1811da584e7197fdab969 |
| Source: `Alice Chen — Engineering Profile` | https://www.notion.so/362f0dd26dc1813ca475ee90ef061325 |
| Source: `Bob Patel — Engineering Profile` | https://www.notion.so/362f0dd26dc181ef96a6e8d5ea78ff65 |
| **`Campaigns` DB** (inline, inside parent page) | https://www.notion.so/4fa6e314c83347319f36008da47cdfd1 |
| Sample row: **`The Outage of Q3`** (Sources pre-filled with all 3 mentions) | https://www.notion.so/The-Outage-of-Q3-362f0dd26dc181f8afc4ca9cee21bd9c |

### IDs (for `.env` / scripts / reference)
```
PARENT_PAGE_ID    = 362f0dd2-6dc1-81fc-b18e-cda136375b63
SEV1_RETRO_ID     = 362f0dd2-6dc1-811d-a584-e7197fdab969
ALICE_PROFILE_ID  = 362f0dd2-6dc1-813c-a475-ee90ef061325
BOB_PROFILE_ID    = 362f0dd2-6dc1-81ef-96a6-e8d5ea78ff65
CAMPAIGNS_DB_ID   = 4fa6e314-c833-4731-9f36-008da47cdfd1
CAMPAIGNS_DS_ID   = daff19f7-30fa-4601-b1e4-45a6d228c766
SAMPLE_ROW_ID     = 362f0dd2-6dc1-81f8-afc4-ca9cee21bd9c
```

The DB has the right schema (`Name`, `Status` with `Setup/Playing/Ended`, `Sources`, `Action`, `CharacterSheetsJSON`, `NarrativeLogJSON`).

---

## ⚠️ Things only you can do (Notion UI doesn't expose them via API)

### 1. Create the `workplace-dnd` internal integration

The pages above were created by the **Notion CLI bot** (your `ntn login` identity). The worker, however, runs as a separate **internal integration** that needs its own grant.

1. Open https://www.notion.so/profile/integrations/internal
2. Click **New internal integration**
3. Name: `workplace-dnd`
4. Workspace: `Ocean Zhang's Space`
5. Save → click **Show** next to the **Internal Integration Secret** → copy it

### 2. Share the parent page with the integration  ← critical step

Permissions cascade to children. If this is wrong, the worker sees nothing.

**Click path** (Notion desktop / web, May 2026 UI):

1. **Open the parent page**: https://www.notion.so/Workplace-D-D-Hackathon-Demo-362f0dd26dc181fcb18ecda136375b63
2. Look at the **top-right corner** of the page. You'll see a row: `Share`  `⭐`  `💬`  `🕒`  `•••`
3. Click the **`•••`** (three dots) at the far right.
4. A menu opens. Scroll down past "Customize page", "Lock page", etc. You'll see **`Connections`** with an arrow `>`.
5. Hover or click **`Connections`** — a submenu opens showing currently-connected integrations (probably empty or showing just `Notion CLI`).
6. At the bottom of that submenu, click **`+ Add connections`**.
7. A search dialog appears. Type **`workplace-dnd`**.
8. Your integration should appear in the dropdown. Click it.
9. Notion shows a confirmation: *"Add `workplace-dnd` to `Workplace D&D — Hackathon Demo`? It will have access to this page and all child pages."* — click **Confirm**.
10. The dialog closes. The integration is now connected. (You can re-open `••• → Connections` to verify it's listed.)

**No additional sharing needed for the source pages, DB, or sample row** — they all inherit access from the parent.

> 💡 If you don't see `workplace-dnd` in the search, it means the integration wasn't created in this workspace. Re-do step 1 and make sure the "Associated workspace" was `Ocean Zhang's Space`.

### 2b. Run the verification script

Once `.env` is filled in (next section) and sharing is done, run:

```bash
npx tsx scripts/verify-setup.ts
```

This checks token format, Notion auth, page access (parent + source + row), and Anthropic auth — pinpointing exactly which step failed.

### 3. Fill in `.env`

```bash
cd /Users/ocean/Desktop/practiceDev/notion/workplace-dnd
cp .env.example .env
```

Edit `.env`:
```
NOTION_API_TOKEN=secret_<paste-from-step-1>
ANTHROPIC_API_KEY=sk-ant-<your-key>
```

### 4. Deploy the worker and grab webhook URLs

```bash
ntn workers deploy        # builds + uploads
ntn workers env push      # pushes .env to the deployed worker
ntn workers webhooks list # prints URLs for startCampaignWebhook, submitAction, endSession
```

Save the three URLs — you'll paste them into the button blocks next.

### 5. Add buttons to the Campaign DB row template

Button blocks with webhook actions are Notion-UI-only — there's no API to create them. This is the most fiddly step (~10 min). Take it slow.

#### 5a. Get to the row template editor

1. Open the **`Workplace D&D — Hackathon Demo`** parent page.
2. Scroll to the **`Campaigns`** inline database.
3. To the right of the **`+ New`** button (top of the DB), click the **`▾`** chevron. (If you don't see the chevron, hover over `+ New`.)
4. A small menu appears: `New page in Campaigns`, `New template`, etc. Click **`+ New template`**.
5. A blank template page opens with the title placeholder `Untitled`. **Rename it to `Default`**.

You're now editing the template. Anything you put in this template's body will be inherited by every new row created from the `+ New` button.

#### 5b. Add the rule preamble

Inside the template body, type these blocks in order:

1. Type `/` and pick **`Heading 3`** → type: `How to play`
2. Press Enter, type `/` and pick **`Paragraph`** → type:
   `Type your move in the Action property at the top. Click "Submit as Alice" or "Submit as Bob". The DM rolls a check and appends the result below. When done, click "End Session" for a recap.`

#### 5c. Add the four button blocks

> **Important: Notion's button UI changed (May 2026).** The old free-form **Body** JSON field is gone. The new `Send webhook` action has three sections: **URL**, **Add custom header** (leave blank), and **Content** — a checklist of the row's properties. There is no longer a way to inject a literal field like `"characterId":"alice"` into the payload from the UI. The trigger row's page ID is always sent automatically at `body.data.id`; that's why the worker has separate `submitAsAlice` and `submitAsBob` webhooks now (one URL per character) instead of one URL with a hardcoded body.

For each button below, do these steps:

(a) Press Enter on a new line.
(b) Type `/button` and pick **`Button`** from the dropdown.
(c) A panel opens with the button settings.
(d) **Name the button** (use the exact name from the table).
(e) Under `Do`, click **`+ Add action`**, then pick **`Send webhook`**.
(f) Three sections appear:
   - **URL** — paste the right webhook URL from `ntn workers webhooks list`.
   - **Add custom header** — leave blank.
   - **Content** — tick at least the **`Name`** checkbox so the payload is non-empty. (The row's page ID is included automatically regardless of which boxes you tick.)
(g) Click **Done**.

Now do this 4 times, once per button:

| # | Button name | Webhook URL (from `ntn workers webhooks list`) | Content checkboxes |
|---|---|---|---|
| 1 | `🎬 Start Campaign` | `startCampaignWebhook` URL | `Name` (at minimum) |
| 2 | `🛡️ Submit as Alice` | `submitAsAlice` URL | `Name` (at minimum) |
| 3 | `🎒 Submit as Bob` | `submitAsBob` URL | `Name` (at minimum) |
| 4 | `🎬 End Session` | `endSession` URL | `Name` (at minimum) |

> Buttons #2 and #3 use **different** webhook URLs — the character is encoded in *which webhook gets called*, not in the body. If you reuse the same URL for both, both buttons will act as the same character.
>
> Emoji in the button names are optional but make the demo look way nicer.

#### 5d. Verify and exit the template

1. Above the template body, click **`← Back to all templates`** or the breadcrumb.
2. Your `Default` template should be listed.
3. Click somewhere outside to dismiss. You're back at the parent page.

> **Variable syntax fallback**: If `{{page.id}}` produces `null` when the button fires (you'll see it in `ntn workers runs logs`), Notion's actual variable token may be different in your build. Some workspaces show `{{trigger.page.id}}` or a "Page ID" chip token. Use whatever Notion autocompletes when you type `{{` in the body field — it will render as a colored chip in the editor and produce the real ID at runtime regardless of what it's spelled as in the UI.

### 6. Make the sample row inherit the template

The `The Outage of Q3` row was created BEFORE the template existed, so it has no buttons. Two fixes — pick one:

- **(easier)** Delete the sample row and recreate it from the template. New row → "Create from Default template" → re-fill `Sources` by `@`-mentioning the 3 source pages.
- **(no re-mention)** Manually add the 4 button blocks to the existing row (same configs as above).

---

## 🎬 First end-to-end test

1. Open the campaign row (or your fresh one).
2. Confirm `Sources` shows three `@`-mentioned pages.
3. Click **Start Campaign**. Wait ~10s.
4. The page body should now show: a quest hook, setting, win condition, and two character sheets for Alice and Bob.
5. Type a first action in the `Action` property, e.g. *"Alice tries to identify which table is locked"*.
6. Click **Submit as Alice**. Wait ~5s. A narrative block should appear under "The story" with a stat-check result.
7. Try one more turn with Bob.
8. Click **End Session**. A "Previously on..." child page should be created.

If anything fails, check logs:
```bash
ntn workers runs list
ntn workers runs logs <run-id>
```

The webhook handlers `console.log` the raw body, which is invaluable for debugging the `{{page.id}}` variable syntax on first run.

---

## Smoke test before adding buttons (optional)

You can test `startCampaign` against the live workspace without the buttons via `--local`:

```bash
ntn workers exec startCampaign --local -d '{"campaignId":"362f0dd2-6dc1-81f8-afc4-ca9cee21bd9c"}'
```

This needs `.env` populated (Notion + Anthropic keys) and the parent page shared with the workplace-dnd integration.
