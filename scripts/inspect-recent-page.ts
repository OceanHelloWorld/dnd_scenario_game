/**
 * Run with:  npx tsx scripts/inspect-recent-page.ts
 *
 * Finds the most recently updated page the integration can see, then:
 *  - prints title, id, last_edited_time, parent
 *  - lists every child block's type (with text preview)
 *  - flags whether any button blocks are present
 *
 * Useful for debugging: "I'm on a Campaign row but I don't see the Submit buttons."
 */
import { Client } from "@notionhq/client";
import fs from "node:fs";
import path from "node:path";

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

function plain(rt: any[]): string {
	if (!Array.isArray(rt)) return "";
	return rt.map((r: any) => r.plain_text ?? "").join("");
}

async function main() {
	loadEnv();
	const token = process.env.NOTION_API_TOKEN;
	if (!token) {
		console.error("NOTION_API_TOKEN missing from .env");
		process.exit(1);
	}
	const notion = new Client({ auth: token });

	const search: any = await notion.search({
		filter: { property: "object", value: "page" },
		sort: { direction: "descending", timestamp: "last_edited_time" },
		page_size: 5,
	});

	if (!search.results.length) {
		console.log("No pages visible to this integration. Did you share the parent page?");
		return;
	}

	console.log("Top 5 most recently edited pages visible to this integration:\n");
	for (const p of search.results) {
		const titleProp: any = Object.values(p.properties ?? {}).find((x: any) => x.type === "title");
		const title = plain(titleProp?.title ?? []) || "(untitled)";
		console.log(`  ${p.last_edited_time}  ${p.id}  "${title}"`);
	}

	const top = search.results[0];
	const titleProp: any = Object.values(top.properties ?? {}).find((x: any) => x.type === "title");
	const topTitle = plain(titleProp?.title ?? []) || "(untitled)";
	console.log(`\nInspecting most recent page: "${topTitle}"`);
	console.log(`  id: ${top.id}`);
	console.log(`  url: ${top.url}`);
	console.log(`  parent: ${JSON.stringify(top.parent)}`);

	// List every property that has content (helpful for DB rows)
	console.log(`\n  Properties:`);
	for (const [name, val] of Object.entries(top.properties ?? {})) {
		const v: any = val;
		let preview = "";
		switch (v.type) {
			case "title":
			case "rich_text":
				preview = plain(v[v.type]);
				break;
			case "select":
				preview = v.select?.name ?? "";
				break;
			case "multi_select":
				preview = (v.multi_select ?? []).map((x: any) => x.name).join(", ");
				break;
			case "status":
				preview = v.status?.name ?? "";
				break;
			default:
				preview = `<${v.type}>`;
		}
		if (preview) console.log(`    ${name} (${v.type}): ${preview.slice(0, 120)}`);
	}

	// List children blocks
	console.log(`\n  Child blocks:`);
	const blocks: any[] = [];
	let cursor: string | undefined = undefined;
	do {
		const res: any = await notion.blocks.children.list({ block_id: top.id, start_cursor: cursor, page_size: 100 });
		blocks.push(...res.results);
		cursor = res.has_more ? res.next_cursor : undefined;
	} while (cursor);

	if (blocks.length === 0) {
		console.log("    (page has no children)");
	}
	let buttonCount = 0;
	let unsupportedCount = 0;
	for (const b of blocks) {
		const type = b.type;
		const data = (b as any)[type];
		let text = "";
		if (data?.rich_text) text = plain(data.rich_text).slice(0, 80);
		else if (type === "callout" && data?.rich_text) text = plain(data.rich_text).slice(0, 80);
		if (type === "button") buttonCount++;
		if (type === "unsupported") unsupportedCount++;
		console.log(`    [${type}] ${text}`);
	}

	console.log(`\n  Summary: ${blocks.length} blocks, ${buttonCount} button blocks, ${unsupportedCount} unsupported (API-opaque) blocks`);
	if (buttonCount === 0) {
		console.log(`\n  ❗ No "button" blocks found in the API response.`);
		console.log(`     Two possibilities:`);
		console.log(`       1) You haven't created the button blocks yet in Notion (see SETUP.md step 5).`);
		console.log(`       2) Notion's API returns button blocks as 'unsupported' rather than 'button' (very common).`);
		console.log(`          → Open the page in Notion UI and visually check for the 4 buttons under the body.`);
	}
}

main().catch((e) => {
	console.error(e);
	process.exit(2);
});
