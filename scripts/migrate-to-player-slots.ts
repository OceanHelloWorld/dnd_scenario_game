/**
 * Run with:  npx tsx scripts/migrate-to-player-slots.ts
 *
 * Migrates the Campaigns DB schema from Alice/Bob-specific properties to
 * generic Player1..Player4 slots, supporting up to 4 players per campaign.
 *
 * Adds (if missing):
 *   - ScenarioSource           rich_text (for @-mentioning the scenario page)
 *   - Player1 / Player2 / Player3 / Player4    rich_text (for @-mentioning character pages)
 *   - ActionPlayer1 / ActionPlayer2 / ActionPlayer3 / ActionPlayer4  rich_text (per-player move input)
 *
 * Leaves existing properties (Action, ActionAlice, ActionBob, Sources, etc.) untouched
 * so legacy curl callers keep working. Hide them in the row view if you want a clean panel.
 *
 * Idempotent.
 */
import { Client } from "@notionhq/client";
import fs from "node:fs";
import path from "node:path";

const CAMPAIGNS_DS_ID = "daff19f7-30fa-4601-b1e4-45a6d228c766";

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
	const notion = new Client({ auth: token });

	const ds: any = await notion.dataSources.retrieve({ data_source_id: CAMPAIGNS_DS_ID });
	const existing = ds.properties ?? {};

	const wanted: string[] = [
		"ScenarioSource",
		"Player1", "Player2", "Player3", "Player4",
		"ActionPlayer1", "ActionPlayer2", "ActionPlayer3", "ActionPlayer4",
	];

	const toAdd: Record<string, any> = {};
	for (const name of wanted) {
		if (existing[name]) {
			console.log(`✓ "${name}" already exists, skipping`);
		} else {
			toAdd[name] = { rich_text: {} };
		}
	}

	if (Object.keys(toAdd).length === 0) {
		console.log("\nAll player-slot properties already present.");
		return;
	}

	await notion.dataSources.update({
		data_source_id: CAMPAIGNS_DS_ID,
		properties: toAdd,
	});

	console.log(`\nAdded ${Object.keys(toAdd).length} properties: ${Object.keys(toAdd).join(", ")}`);
	console.log(`\nNext: open any Campaign row in Notion. You'll see the new properties in the panel.`);
	console.log(`Per campaign, fill in:`);
	console.log(`  ScenarioSource  →  @-mention the scenario page (e.g. Sev-1 Retrospective)`);
	console.log(`  Player1         →  @-mention the character page for player 1 (e.g. Alice Chen)`);
	console.log(`  Player2         →  @-mention the character page for player 2 (e.g. Bob Patel)`);
	console.log(`  Player3, Player4 →  optional, for 3-4 player games`);
}

main().catch((e) => {
	console.error("Failed:", e);
	process.exit(2);
});
