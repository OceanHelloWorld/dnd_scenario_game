/**
 * Run with:  npx tsx scripts/reset-campaign.ts <campaignRowId>
 *   default: 362f0dd2-6dc1-81f8-afc4-ca9cee21bd9c (The Outage of Q3)
 *
 * Wipes a Campaign row back to a fresh "Setup" state:
 *   - Archives every child block on the page.
 *   - Clears Action, ActionAlice, ActionBob, CharacterSheetsJSON, NarrativeLogJSON.
 *   - Sets Status back to "Setup".
 *
 * Safe because all buttons live as DB properties (not body blocks) in the new
 * architecture, so wiping the body can never break button wiring.
 */
import { Client } from "@notionhq/client";
import fs from "node:fs";
import path from "node:path";

const DEFAULT_CAMPAIGN_ID = "362f0dd2-6dc1-81f8-afc4-ca9cee21bd9c";

function loadEnv() {
	const envPath = path.join(process.cwd(), ".env");
	if (!fs.existsSync(envPath)) return;
	const raw = fs.readFileSync(envPath, "utf8");
	for (const line of raw.split("\n")) {
		const t = line.trim();
		if (!t || t.startsWith("#")) continue;
		const eq = t.indexOf("=");
		if (eq === -1) continue;
		const k = t.slice(0, eq).trim();
		let v = t.slice(eq + 1).trim();
		if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
		if (!(k in process.env)) process.env[k] = v;
	}
}

async function main() {
	loadEnv();
	const token = process.env.NOTION_API_TOKEN;
	if (!token) {
		console.error("NOTION_API_TOKEN missing from .env");
		process.exit(1);
	}
	const campaignId = process.argv[2] ?? DEFAULT_CAMPAIGN_ID;
	const notion = new Client({ auth: token });

	console.log(`Resetting campaign ${campaignId}…\n`);

	const blocks: any[] = [];
	let cursor: string | undefined = undefined;
	do {
		const res: any = await notion.blocks.children.list({ block_id: campaignId, start_cursor: cursor, page_size: 100 });
		blocks.push(...res.results);
		cursor = res.has_more ? res.next_cursor : undefined;
	} while (cursor);

	console.log(`Found ${blocks.length} child blocks. Archiving all of them…`);
	let archived = 0;
	for (const b of blocks) {
		try {
			await notion.blocks.delete({ block_id: b.id });
			archived++;
		} catch (e: any) {
			console.log(`  ERROR  [${b.type}] ${e.message}`);
		}
	}

	const properties: any = {
		Status: { select: { name: "Setup" } },
		Action: { rich_text: [{ type: "text", text: { content: "" } }] },
		ActionPlayer1: { rich_text: [{ type: "text", text: { content: "" } }] },
		ActionPlayer2: { rich_text: [{ type: "text", text: { content: "" } }] },
		ActionPlayer3: { rich_text: [{ type: "text", text: { content: "" } }] },
		ActionPlayer4: { rich_text: [{ type: "text", text: { content: "" } }] },
		CharacterSheetsJSON: { rich_text: [{ type: "text", text: { content: "" } }] },
		NarrativeLogJSON: { rich_text: [{ type: "text", text: { content: "" } }] },
	};
	// NOTE: Player1..Player4 (the @-mentioned character pages) and ScenarioSource
	// are configuration — not state — so we deliberately leave them intact.
	await notion.pages.update({ page_id: campaignId, properties });

	console.log(`\nDone. Archived ${archived}/${blocks.length} blocks.`);
	console.log(`Status → "Setup". All Action/state properties cleared.`);
	console.log(`\nNext: click the StartCampaign button property on the row to regenerate a fresh intro.`);
}

main().catch((e) => {
	console.error("Failed:", e);
	process.exit(2);
});
