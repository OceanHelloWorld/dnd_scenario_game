/**
 * Run with:  npx tsx scripts/verify-setup.ts
 *
 * Verifies the workplace-dnd integration setup end-to-end:
 *   1. .env is loaded and tokens look well-formed
 *   2. NOTION_API_TOKEN authenticates against Notion
 *   3. The parent page is shared with the integration
 *   4. The source pages and Campaigns DB are reachable (sharing cascaded)
 *   5. ANTHROPIC_API_KEY makes a successful call to Claude
 *
 * No writes are performed.
 */
import { Client } from "@notionhq/client";
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";

const PARENT_PAGE_ID = "362f0dd2-6dc1-81fc-b18e-cda136375b63";
const SAMPLE_ROW_ID = "362f0dd2-6dc1-81f8-afc4-ca9cee21bd9c";
const SEV1_RETRO_ID = "362f0dd2-6dc1-811d-a584-e7197fdab969";

function loadEnv() {
	const envPath = path.join(process.cwd(), ".env");
	if (!fs.existsSync(envPath)) return;
	const raw = fs.readFileSync(envPath, "utf8");
	for (const line of raw.split("\n")) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		const eq = trimmed.indexOf("=");
		if (eq === -1) continue;
		const key = trimmed.slice(0, eq).trim();
		let value = trimmed.slice(eq + 1).trim();
		if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
			value = value.slice(1, -1);
		}
		if (!(key in process.env)) process.env[key] = value;
	}
}

type Check = { name: string; pass: boolean; detail: string };
const results: Check[] = [];
function record(name: string, pass: boolean, detail: string) {
	results.push({ name, pass, detail });
	const icon = pass ? "✅" : "❌";
	console.log(`${icon} ${name}\n   ${detail}\n`);
}

async function main() {
	loadEnv();

	// 1. Token formats
	const notionToken = process.env.NOTION_API_TOKEN ?? "";
	const anthropicKey = process.env.ANTHROPIC_API_KEY ?? "";

	if (!notionToken) {
		record("NOTION_API_TOKEN present", false, ".env is missing NOTION_API_TOKEN. Add it from your workplace-dnd integration's 'Internal Integration Secret'.");
	} else {
		const looksLikeSecret = notionToken.startsWith("secret_") || notionToken.startsWith("ntn_");
		record(
			"NOTION_API_TOKEN format looks plausible",
			looksLikeSecret,
			looksLikeSecret
				? `Starts with "${notionToken.slice(0, 7)}…", length ${notionToken.length}. Internal-integration secrets typically start with "secret_" or "ntn_".`
				: `Got "${notionToken.slice(0, 12)}…" (length ${notionToken.length}). Expected a string starting with "secret_" or "ntn_". Did you paste the integration name instead of the secret?`,
		);
	}

	if (!anthropicKey) {
		record("ANTHROPIC_API_KEY present", false, ".env is missing ANTHROPIC_API_KEY.");
	} else {
		record(
			"ANTHROPIC_API_KEY format looks plausible",
			anthropicKey.startsWith("sk-ant-"),
			anthropicKey.startsWith("sk-ant-")
				? `Starts with "sk-ant-…", length ${anthropicKey.length}.`
				: `Got "${anthropicKey.slice(0, 10)}…". Anthropic keys start with "sk-ant-".`,
		);
	}

	if (!notionToken) {
		summarize();
		return;
	}

	const notion = new Client({ auth: notionToken });

	// 2. Token authenticates
	try {
		const me: any = await notion.users.me({});
		record("Notion token authenticates", true, `Authenticated as bot: "${me.name}" (id ${me.id})`);
	} catch (err: any) {
		record("Notion token authenticates", false, `Notion rejected the token: ${err.message ?? err}`);
		summarize();
		return;
	}

	// 3. Parent page accessible
	try {
		const page: any = await notion.pages.retrieve({ page_id: PARENT_PAGE_ID });
		const title = page.properties?.title?.title?.[0]?.plain_text ?? "(no title)";
		record("Parent page is shared with this integration", true, `Read page "${title}" successfully.`);
	} catch (err: any) {
		record(
			"Parent page is shared with this integration",
			false,
			`Could not read the parent page: ${err.message ?? err}\n   → Open https://www.notion.so/Workplace-D-D-Hackathon-Demo-362f0dd26dc181fcb18ecda136375b63\n   → ••• menu → Connections → + Add connections → pick "workplace-dnd".`,
		);
	}

	// 4. Source page accessible (cascade check)
	try {
		const page: any = await notion.pages.retrieve({ page_id: SEV1_RETRO_ID });
		const title = page.properties?.title?.title?.[0]?.plain_text ?? "(no title)";
		record("Source pages reachable (cascade worked)", true, `Read source page "${title}".`);
	} catch (err: any) {
		record(
			"Source pages reachable (cascade worked)",
			false,
			`Could not read the sev-1 source page: ${err.message ?? err}\n   This is unusual if the parent worked — try toggling the integration's access on the parent page.`,
		);
	}

	// 5. Sample row accessible + has Sources mentions
	try {
		const page: any = await notion.pages.retrieve({ page_id: SAMPLE_ROW_ID });
		const sources = page.properties?.Sources?.rich_text ?? [];
		const mentionCount = sources.filter((rt: any) => rt.type === "mention" && rt.mention?.type === "page").length;
		record(
			"Campaign row reachable & Sources populated",
			mentionCount >= 3,
			mentionCount >= 3
				? `Row title: "${page.properties?.Name?.title?.[0]?.plain_text ?? "?"}", Sources has ${mentionCount} page mentions. Ready to run startCampaign.`
				: `Found row but Sources has only ${mentionCount} page mentions (expected 3). @-mention the three source pages in the Sources property.`,
		);
	} catch (err: any) {
		record("Campaign row reachable", false, `Could not read the campaign row: ${err.message ?? err}`);
	}

	// 6. Anthropic key works
	if (anthropicKey) {
		try {
			const anthropic = new Anthropic({ apiKey: anthropicKey });
			const resp = await anthropic.messages.create({
				model: "claude-sonnet-4-6",
				max_tokens: 32,
				messages: [{ role: "user", content: "Reply with the single word: ok" }],
			});
			const text = resp.content[0]?.type === "text" ? resp.content[0].text : "";
			record("Anthropic API works", text.toLowerCase().includes("ok"), `Claude replied: "${text.trim()}"`);
		} catch (err: any) {
			record("Anthropic API works", false, `Anthropic call failed: ${err.message ?? err}`);
		}
	}

	summarize();
}

function summarize() {
	const passed = results.filter((r) => r.pass).length;
	const total = results.length;
	console.log("─".repeat(60));
	console.log(`${passed}/${total} checks passed`);
	if (passed < total) {
		console.log("\nFix the failed checks above, then re-run: npx tsx scripts/verify-setup.ts");
		process.exit(1);
	} else {
		console.log("\nAll green. You can deploy with: ntn workers deploy");
	}
}

main().catch((err) => {
	console.error("Unexpected error:", err);
	process.exit(2);
});
