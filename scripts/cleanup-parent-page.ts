/**
 * Run with:  npx tsx scripts/cleanup-parent-page.ts
 *
 * Tidies the parent page ("Workplace D&D — Hackathon Demo"):
 *   - Keeps every `child_page` (your source pages: Sev-1 retro, Alice, Bob, Priya, ...)
 *     and every `child_database` (the Campaigns DB).
 *   - Archives every other block (paragraphs, headings, callouts, list items, dividers,
 *     link_to_page, quotes, toggles) — i.e. the prose/layout junk that accumulated.
 *   - Appends a fresh, clean intro structure: header callout, "How to play" toggle,
 *     a Setup checklist, and section headings for Source Material and Campaigns.
 *
 * After the script finishes, in Notion: drag the newly-appended intro section up to the
 * top of the page (one drag), or just leave it at the bottom — content is correct
 * either way.
 *
 * Idempotent in spirit: if you run it twice, the second run archives the previously
 * appended intro callout/headings and writes them again at the bottom.
 */
import { Client } from "@notionhq/client";
import fs from "node:fs";
import path from "node:path";

const PARENT_PAGE_ID = "362f0dd2-6dc1-81fc-b18e-cda136375b63";

const ARCHIVE_TYPES = new Set([
	"paragraph",
	"heading_1",
	"heading_2",
	"heading_3",
	"callout",
	"bulleted_list_item",
	"numbered_list_item",
	"divider",
	"quote",
	"toggle",
	"link_to_page",
	"to_do",
]);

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

	console.log(`Cleaning up parent page ${PARENT_PAGE_ID}…\n`);

	// 1. Walk current children.
	const blocks: any[] = [];
	let cursor: string | undefined = undefined;
	do {
		const res: any = await notion.blocks.children.list({ block_id: PARENT_PAGE_ID, start_cursor: cursor, page_size: 100 });
		blocks.push(...res.results);
		cursor = res.has_more ? res.next_cursor : undefined;
	} while (cursor);

	console.log(`Found ${blocks.length} child blocks.`);
	let archived = 0, kept = 0;
	for (const b of blocks) {
		if (b.type === "child_page" || b.type === "child_database") {
			kept++;
			continue;
		}
		if (!ARCHIVE_TYPES.has(b.type)) {
			kept++;
			console.log(`  keep (unknown type) [${b.type}]`);
			continue;
		}
		try {
			await notion.blocks.delete({ block_id: b.id });
			archived++;
		} catch (e: any) {
			console.log(`  ERROR  [${b.type}] ${e.message}`);
		}
	}
	console.log(`Archived ${archived} junk blocks. Kept ${kept} (child pages + databases).\n`);

	// 2. Append fresh, clean intro structure.
	const children: any[] = [
		// Top callout
		{ object: "block", type: "callout", callout: {
			rich_text: [
				{ type: "text", text: { content: "🎲 Workplace D&D\n" }, annotations: { bold: true } as any },
				{ type: "text", text: { content: "A collaborative AI-DM tabletop RPG built entirely on Notion. Players bring in real workspace pages (incident retros, profiles, project plans) and Claude turns them into a fantasy-but-grounded quest with stat-based dice checks." } },
			],
			icon: { type: "emoji", emoji: "🎲" },
			color: "yellow_background",
		} },

		// Section: How it works
		{ object: "block", type: "heading_2", heading_2: { rich_text: [{ type: "text", text: { content: "🚀 How it works" } }] } },
		{ object: "block", type: "toggle", toggle: {
			rich_text: [{ type: "text", text: { content: "One-time setup (click to expand)" }, annotations: { bold: true } as any }],
			children: [
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "Deploy the worker and grab webhook URLs by running " } }, { type: "text", text: { content: "ntn workers deploy && ntn workers env push && ntn workers webhooks list" }, annotations: { code: true } as any }, { type: "text", text: { content: " in the project directory." } }] } } as any,
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "On the Campaigns DB below: open ⋯ → Properties → add 6 Button properties (StartCampaign, SubmitAsPlayer1, SubmitAsPlayer2, SubmitAsPlayer3, SubmitAsPlayer4, EndSession). Wire each to the matching webhook URL with the Name checkbox ticked." } }] } } as any,
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "(Optional) In any row, reorder the property panel into per-player groups: [Player N → ActionPlayer N → SubmitAsPlayer N], then [StartCampaign, EndSession] at the end. Hide legacy Action/Sources properties." } }] } } as any,
			],
		} },
		{ object: "block", type: "toggle", toggle: {
			rich_text: [{ type: "text", text: { content: "Per campaign (click to expand)" }, annotations: { bold: true } as any }],
			children: [
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "Click + New in the Campaigns table below." } }] } } as any,
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "Fill the row: " } }, { type: "text", text: { content: "Name" }, annotations: { code: true } as any }, { type: "text", text: { content: " (campaign title), then @-mention a scenario page in " } }, { type: "text", text: { content: "ScenarioSource" }, annotations: { code: true } as any }, { type: "text", text: { content: " and a character page in " } }, { type: "text", text: { content: "Player1" }, annotations: { code: true } as any }, { type: "text", text: { content: ", " } }, { type: "text", text: { content: "Player2" }, annotations: { code: true } as any }, { type: "text", text: { content: ", (and optionally Player3 / Player4)." } }] } } as any,
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "Click " } }, { type: "text", text: { content: "StartCampaign" }, annotations: { bold: true } as any }, { type: "text", text: { content: ". Wait ~20s. The row's page body fills with quest, party, and turn-instruction callouts." } }] } } as any,
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "Each player types into their own " } }, { type: "text", text: { content: "ActionPlayerN" }, annotations: { code: true } as any }, { type: "text", text: { content: " field and clicks " } }, { type: "text", text: { content: "SubmitAsPlayerN" }, annotations: { code: true } as any }, { type: "text", text: { content: " to take a turn." } }] } } as any,
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "When the quest resolves, click " } }, { type: "text", text: { content: "EndSession" }, annotations: { bold: true } as any }, { type: "text", text: { content: " for an auto-generated recap." } }] } } as any,
			],
		} },

		{ object: "block", type: "divider", divider: {} },

		// Section: Source material
		{ object: "block", type: "heading_2", heading_2: { rich_text: [{ type: "text", text: { content: "🗂️ Source material" } }] } },
		{ object: "block", type: "paragraph", paragraph: {
			rich_text: [{ type: "text", text: { content: "Canonical Notion pages used as game material. @-mention these in a campaign row's ScenarioSource or PlayerN field." }, annotations: { italic: true, color: "gray" as any } as any }],
		} },

		{ object: "block", type: "divider", divider: {} },

		// Section: Campaigns
		{ object: "block", type: "heading_2", heading_2: { rich_text: [{ type: "text", text: { content: "🎲 Campaigns" } }] } },
		{ object: "block", type: "paragraph", paragraph: {
			rich_text: [{ type: "text", text: { content: "The Campaigns database below holds every game session. Click into a row to play." }, annotations: { italic: true, color: "gray" as any } as any }],
		} },
	];

	await notion.blocks.children.append({ block_id: PARENT_PAGE_ID, children });

	console.log(`Appended fresh intro structure (${children.length} blocks).`);
	console.log(`\nDone. Open the parent page in Notion:`);
	console.log(`  https://www.notion.so/Workplace-D-D-Hackathon-Demo-362f0dd26dc181fcb18ecda136375b63`);
	console.log(`\nThe new intro section is at the BOTTOM. Drag it to the top once (the section headings make it easy to find).`);
}

main().catch((e) => {
	console.error("Failed:", e);
	process.exit(2);
});
