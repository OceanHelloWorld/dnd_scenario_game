/**
 * Run with:  npx tsx scripts/rename-fictional-characters.ts
 *
 * Rewrites the 4 fictional resume pages + the OpenAI Saga scenario doc to use
 * punny names that are still obviously recognizable:
 *
 *   Sam Altman      → Stan Altman
 *   Greg Brockman   → Greg Lockman
 *   Ilya Sutskever  → Ilya Sutskeptic
 *   Ivan Zhao       → Ivan Zen-Zhao
 *
 * For each page: updates the page title, then walks every child block,
 * rewriting any rich_text content that mentions the old names — preserving
 * block type, icon, color, and formatting.
 *
 * Safe to re-run: substitutions are idempotent (the regex won't double-replace
 * once a name has been changed, because the new names don't match the old patterns).
 */
import { Client } from "@notionhq/client";
import fs from "node:fs";
import path from "node:path";

const PAGE_IDS = [
	"363f0dd2-6dc1-815a-bfdf-f83f65f645ab", // Ivan Zhao resume
	"363f0dd2-6dc1-8178-b514-f5977c143074", // Leadership Crisis scenario
	"363f0dd2-6dc1-811e-baf1-c9e9bb67f0f2", // Sam Altman resume
	"363f0dd2-6dc1-81dc-964a-cb70673087e7", // Greg Brockman resume
	"363f0dd2-6dc1-812e-8789-e629252d8f4e", // Ilya Sutskever resume
];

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

// Apply substitutions with word boundaries so we don't catch unrelated words.
// Order: full names first, then standalone first-names. (Order doesn't actually
// matter for correctness since the new names don't overlap the old patterns.)
function substitute(text: string): string {
	return text
		.replace(/\bSam Altman\b/g, "Stan Altman")
		.replace(/\bGreg Brockman\b/g, "Greg Lockman")
		.replace(/\bIlya Sutskever\b/g, "Ilya Sutskeptic")
		.replace(/\bIvan Zhao\b/g, "Ivan Zen-Zhao")
		.replace(/\bSam\b/g, "Stan");
}

// Get the rich_text array from a block, regardless of type.
function getRichText(block: any): any[] | undefined {
	return block?.[block.type]?.rich_text;
}

// Apply substitution to each rich_text item's text.content. Returns the new
// rich_text array if any item changed, otherwise undefined (so we can skip the write).
function rewriteRichText(rt: any[]): any[] | undefined {
	let changed = false;
	const next = rt.map((item) => {
		if (item.type !== "text" || !item.text?.content) return item;
		const original = item.text.content;
		const replaced = substitute(original);
		if (replaced === original) return item;
		changed = true;
		return { ...item, text: { ...item.text, content: replaced } };
	});
	return changed ? next : undefined;
}

async function main() {
	loadEnv();
	const token = process.env.NOTION_API_TOKEN;
	if (!token) {
		console.error("NOTION_API_TOKEN missing from .env");
		process.exit(1);
	}
	const notion = new Client({ auth: token });

	for (const pageId of PAGE_IDS) {
		const page: any = await notion.pages.retrieve({ page_id: pageId });
		const titleProp: any = Object.values(page.properties ?? {}).find((p: any) => p.type === "title");
		const oldTitle = (titleProp?.title ?? []).map((t: any) => t.plain_text ?? "").join("");
		const newTitle = substitute(oldTitle);

		console.log(`\n[${pageId}] "${oldTitle}"`);
		if (newTitle !== oldTitle) {
			await notion.pages.update({
				page_id: pageId,
				properties: {
					title: { title: [{ type: "text", text: { content: newTitle } }] },
				},
			});
			console.log(`  title → "${newTitle}"`);
		} else {
			console.log(`  title unchanged`);
		}

		// Walk all child blocks (paginate).
		const blocks: any[] = [];
		let cursor: string | undefined = undefined;
		do {
			const res: any = await notion.blocks.children.list({ block_id: pageId, start_cursor: cursor, page_size: 100 });
			blocks.push(...res.results);
			cursor = res.has_more ? res.next_cursor : undefined;
		} while (cursor);

		let edited = 0;
		for (const block of blocks) {
			const rt = getRichText(block);
			if (!rt || rt.length === 0) continue;
			const newRt = rewriteRichText(rt);
			if (!newRt) continue;

			// Preserve icon/color/etc. by spreading the existing block-data, only
			// overriding rich_text.
			const blockData = block[block.type];
			const updatePayload: any = {
				block_id: block.id,
				[block.type]: { ...blockData, rich_text: newRt },
			};
			await notion.blocks.update(updatePayload);
			edited++;
		}
		console.log(`  blocks edited: ${edited}/${blocks.length}`);
	}

	console.log("\nDone.\n");
	console.log("New names:");
	console.log("  Sam Altman     → Stan Altman");
	console.log("  Greg Brockman  → Greg Lockman");
	console.log("  Ilya Sutskever → Ilya Sutskeptic");
	console.log("  Ivan Zhao      → Ivan Zen-Zhao");
}

main().catch((e) => {
	console.error("Failed:", e);
	process.exit(2);
});
