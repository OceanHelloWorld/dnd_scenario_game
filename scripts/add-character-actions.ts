/**
 * Run with:  npx tsx scripts/add-character-actions.ts
 *
 * Adds two rich_text properties — ActionAlice and ActionBob — to the Campaigns
 * data source, so each character has their own input field. Idempotent: skips
 * any property that already exists.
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

	const wanted = ["ActionAlice", "ActionBob"] as const;
	const toAdd: Record<string, any> = {};
	for (const name of wanted) {
		if (existing[name]) {
			console.log(`✓ "${name}" already exists, skipping`);
		} else {
			toAdd[name] = { rich_text: {} };
		}
	}

	if (Object.keys(toAdd).length === 0) {
		console.log("\nNothing to do — both properties already present.");
		return;
	}

	await notion.dataSources.update({
		data_source_id: CAMPAIGNS_DS_ID,
		properties: toAdd,
	});

	console.log(`\nAdded ${Object.keys(toAdd).length} new propert${Object.keys(toAdd).length === 1 ? "y" : "ies"}: ${Object.keys(toAdd).join(", ")}`);
	console.log("\nOpen any Campaign row in Notion — you should see ActionAlice and ActionBob in the property panel.");
}

main().catch((e) => {
	console.error("Failed:", e);
	process.exit(2);
});
