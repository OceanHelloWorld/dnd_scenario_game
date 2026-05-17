import { Worker } from "@notionhq/workers";
import { j } from "@notionhq/workers/schema-builder";
import { callClaude, parseJsonResponse } from "./anthropic.js";
import {
	CAMPAIGN_GENERATOR_SYSTEM,
	DM_TURN_SYSTEM,
	RECAP_SYSTEM,
} from "./prompts.js";
import {
	appendNarrativeBlock,
	appendTurnBlocks,
	extractMentionedPageIds,
	fetchPageAsMarkdown,
	parseCampaignRow,
	updateCampaignRow,
	writeCampaignIntro,
} from "./notion.js";
import type { CampaignState, Character, Quest, Turn } from "./types.js";

const worker = new Worker();
export default worker;

// Notion button webhooks (May 2026 UI) post the trigger row at body.data.id,
// not in a hand-written body. Older callers (curl, ntn workers exec) used
// {campaignId}, so we accept both shapes.
function extractCampaignId(body: any): string {
	if (body?.data?.object === "page" && body?.data?.id) return String(body.data.id).trim();
	if (body?.campaignId) return String(body.campaignId).trim();
	return "";
}

// ─────────────────────────────────────────────────────────────────────────
// startCampaign — TOOL
// Invoked via Custom Agent OR `ntn workers exec startCampaign --local -d '{"campaignId":"<row-id>"}'`
// Reads the Campaign row's Sources rich-text, follows @-mentions to source pages,
// generates the quest + character sheets via Claude, and writes the intro into the row's page body.
// ─────────────────────────────────────────────────────────────────────────
async function startCampaignFlow(notion: any, campaignId: string): Promise<string> {
	const rowPage = await notion.pages.retrieve({ page_id: campaignId });
	const row = parseCampaignRow(rowPage);

	if (row.status === "Playing" || row.status === "Ended") {
		const msg = `Campaign is already in "${row.status}" state — refusing to re-generate the intro (it would stack on top of the existing one). To restart: run the reset script, or change Status back to "Setup" and delete the existing intro blocks.`;
		await appendNarrativeBlock(notion, campaignId, { speaker: "🛑 DM", body: msg });
		return msg;
	}

	// Resolve scenario + per-player source pages.
	const scenarioIds = extractMentionedPageIds(row.scenarioSourceRichText);
	const playerSlotIds: (string | null)[] = row.playerSourcesRichText.map((rt) => {
		const ids = extractMentionedPageIds(rt);
		return ids[0] ?? null;
	});

	// Legacy fallback: if the new fields are empty but the old Sources field is populated,
	// fall back to the legacy "everything in Sources" mode so old rows still work.
	const allLegacyIds = extractMentionedPageIds(row.sourcesRichText);
	const usingLegacy =
		scenarioIds.length === 0 &&
		playerSlotIds.every((id) => !id) &&
		allLegacyIds.length > 0;

	if (
		!usingLegacy &&
		scenarioIds.length === 0 &&
		playerSlotIds.every((id) => !id)
	) {
		const msg = `No source pages found. @-mention a scenario in **ScenarioSource** and at least one character page in **Player1**, then click Start Campaign again.`;
		await appendNarrativeBlock(notion, campaignId, { speaker: "🛑 DM", body: msg });
		return msg;
	}

	// Build labeled source list. We tell the model exactly which source is the
	// scenario seed and which page maps to which player slot.
	const labeledSources: { label: string; pageId: string }[] = [];
	if (usingLegacy) {
		allLegacyIds.forEach((id, i) => labeledSources.push({ label: i === 0 ? "scenario" : `player${i}`, pageId: id }));
	} else {
		for (const sid of scenarioIds) labeledSources.push({ label: "scenario", pageId: sid });
		playerSlotIds.forEach((id, idx) => {
			if (id) labeledSources.push({ label: `player${idx + 1}`, pageId: id });
		});
	}

	const sources = await Promise.all(
		labeledSources.map(async (s) => {
			const fetched = await fetchPageAsMarkdown(notion, s.pageId).catch((e) => ({ title: `<error: ${e.message}>`, markdown: "" }));
			return { label: s.label, ...fetched };
		}),
	);
	const sourceBlob = sources.map((s) => `<source role="${s.label}" title="${s.title}">\n${s.markdown}\n</source>`).join("\n\n");

	const playerCount = labeledSources.filter((s) => s.label.startsWith("player")).length;
	const playerIdHint = Array.from({ length: playerCount }, (_, i) => `"player${i + 1}"`).join(", ");

	const raw = await callClaude({
		system: CAMPAIGN_GENERATOR_SYSTEM,
		user: `Here are the source pages the players chose. Each source is tagged with its role ("scenario" or "playerN").\n\n${sourceBlob}\n\nGenerate the campaign now. Produce exactly ${playerCount} character${playerCount === 1 ? "" : "s"} with ids ${playerIdHint} (in that order, matching the playerN labels on the sources).`,
		maxTokens: 3000,
	});
	const generated = parseJsonResponse<CampaignState>(raw);

	await writeCampaignIntro(notion, campaignId, {
		hook: generated.quest.hook,
		setting: generated.quest.setting,
		winCondition: generated.quest.winCondition,
		characters: generated.characters,
	});

	await updateCampaignRow(notion, campaignId, {
		status: "Playing",
		characterSheetsJSON: JSON.stringify(generated),
		narrativeLogJSON: JSON.stringify([]),
	});

	const names = generated.characters.map((c) => c.name).join(", ");
	return `Campaign ready. The party (${names}) awaits the first move. Each player: type your move in your ActionPlayerN property and click SubmitAsPlayerN.`;
}

worker.tool("startCampaign", {
	title: "Start a Workplace D&D campaign",
	description: "Reads the @-mentioned source pages on a Campaign row and generates a quest hook + character sheets, then writes them into the row's page body.",
	schema: j.object({
		campaignId: j.string().describe("The Notion page ID of the Campaign DB row to initialize."),
	}),
	execute: async ({ campaignId }, { notion }) => startCampaignFlow(notion, campaignId),
});

// ─────────────────────────────────────────────────────────────────────────
// startCampaignWebhook — WEBHOOK
// Fired by the "Start Campaign" button on the Campaign row template.
// Same logic as the tool, but reachable from a button click.
// Payload: { campaignId: "<row id>" }
// ─────────────────────────────────────────────────────────────────────────
worker.webhook("startCampaignWebhook", {
	title: "Start Campaign (webhook)",
	description: "Button-triggered version of startCampaign. Reads source pages, generates quest+characters, writes intro into the row.",
	execute: async (events, { notion }) => {
		for (const event of events) {
			const body = event.body as any;
			console.log("startCampaignWebhook body:", JSON.stringify(body));
			const campaignId = extractCampaignId(body);
			if (!campaignId) {
				console.error("Missing campaignId in payload");
				continue;
			}
			await startCampaignFlow(notion, campaignId);
		}
	},
});

// ─────────────────────────────────────────────────────────────────────────
// submitAction flow — shared logic for one turn
// Reads the right per-player action property, asks Claude for a DM response,
// rolls a d20 if needed, appends the result blocks, and clears that property.
//
// source selects which property holds the move text:
//   "action"        — legacy single field, used by the curl/exec path
//   "actionPlayerN" — used when a "Submit as Player N" button fires (N = 1-4)
// ─────────────────────────────────────────────────────────────────────────
type ActionSource = "action" | "actionPlayer1" | "actionPlayer2" | "actionPlayer3" | "actionPlayer4";

async function submitActionFlow(
	notion: any,
	campaignId: string,
	characterId: string,
	source: ActionSource = "action",
): Promise<void> {
	const rowPage = await notion.pages.retrieve({ page_id: campaignId });
	const row = parseCampaignRow(rowPage);
	if (row.status !== "Playing") {
		await appendNarrativeBlock(notion, campaignId, {
			speaker: "🛑 DM",
			body: `Campaign is not currently in Playing status (status="${row.status}"). Did you click StartCampaign first?`,
		});
		return;
	}

	let actionText: string;
	let displayPropName: string;
	if (source === "action") {
		actionText = row.action.trim();
		displayPropName = "Action";
	} else {
		const slot = Number(source.replace("actionPlayer", ""));
		actionText = (row.actionPlayers[slot - 1] ?? "").trim();
		displayPropName = `ActionPlayer${slot}`;
	}
	if (!actionText) {
		await appendNarrativeBlock(notion, campaignId, {
			speaker: "🛑 DM",
			body: `No action provided in the **${displayPropName}** property. Type your move there, then click the button again.`,
		});
		return;
	}

	const state = JSON.parse(row.characterSheetsJSON) as CampaignState;
	const character = state.characters.find((c) => c.id === characterId);
	if (!character) {
		const ids = state.characters.map((c) => `"${c.id}"`).join(", ");
		await appendNarrativeBlock(notion, campaignId, {
			speaker: "🛑 DM",
			body: `Button is bound to characterId="${characterId}", but this campaign's characters have ids: ${ids}. The button URL is pointed at the wrong character webhook, or the campaign was generated with non-matching slugs.`,
		});
		return;
	}
	const log = JSON.parse(row.narrativeLogJSON || "[]") as Turn[];

	const userMessage = renderTurnPrompt({ state, log, character, action: actionText });
	const raw = await callClaude({ system: DM_TURN_SYSTEM, user: userMessage, maxTokens: 1500 });
	const dm = parseJsonResponse<DMResponse>(raw);

	let finalNarrative = dm.narrative;
	let statCheck: Turn["statCheck"];
	if (dm.needsCheck && dm.stat && typeof dm.target === "number") {
		const stat = character.stats.find((s) => s.name === dm.stat);
		const statValue = stat?.value ?? 10;
		const d20 = Math.floor(Math.random() * 20) + 1;
		const roll = d20 + (statValue - 10);
		const success = roll >= dm.target;
		statCheck = { stat: dm.stat, target: dm.target, roll, success };
		const continuation = success ? dm.successNarrative : dm.failureNarrative;
		finalNarrative = `${dm.narrative}\n\n${continuation ?? ""}`.trim();
	}

	const turn: Turn = {
		turnNumber: log.length + 1,
		characterId,
		action: actionText,
		narrative: finalNarrative,
		statCheck,
	};
	log.push(turn);

	await appendTurnBlocks(notion, campaignId, {
		turnNumber: turn.turnNumber,
		speakerName: character.name,
		speakerEmoji: character.emoji || "🎲",
		action: actionText,
		narrative: finalNarrative,
		statCheck,
	});

	await updateCampaignRow(notion, campaignId, {
		[source]: "",
		narrativeLogJSON: JSON.stringify(log),
	});
}

// submitAction — legacy webhook kept for curl / `ntn workers exec` callers
// that can pass an explicit { campaignId, characterId } body. The Notion
// button UI (May 2026) can't construct that payload, so buttons use the
// per-character webhooks below instead.
worker.webhook("submitAction", {
	title: "Submit Action (legacy / curl)",
	description: "Legacy: expects { campaignId, characterId } in the body. Notion buttons should call submitAsAlice / submitAsBob instead.",
	execute: async (events, { notion }) => {
		for (const event of events) {
			const body = event.body as any;
			console.log("submitAction webhook body:", JSON.stringify(body));
			const campaignId = extractCampaignId(body);
			const characterId = String(body?.characterId ?? "").trim();
			if (!campaignId || !characterId) {
				console.error("Invalid payload, skipping:", { campaignId, characterId });
				continue;
			}
			await submitActionFlow(notion, campaignId, characterId);
		}
	},
});

// submitAsPlayer1..4 — one webhook per player slot. The slot determines:
//   - which ActionPlayerN property to read (and clear)
//   - which characterId to look up in the campaign state ("player1"..."player4")
// Buttons are configured once on the DB and never need re-mapping per campaign,
// because the worker uses positional player IDs rather than character names.
for (let slot = 1; slot <= 4; slot++) {
	const N = slot;
	const characterId = `player${N}`;
	const sourceKey = `actionPlayer${N}` as ActionSource;
	worker.webhook(`submitAsPlayer${N}`, {
		title: `Submit Action — Player ${N}`,
		description: `Player clicked 'Submit as Player ${N}'. Reads ActionPlayer${N} and runs a DM turn as the character in slot ${N}.`,
		execute: async (events, { notion }) => {
			for (const event of events) {
				const body = event.body as any;
				console.log(`submitAsPlayer${N} webhook body:`, JSON.stringify(body));
				const campaignId = extractCampaignId(body);
				if (!campaignId) {
					console.error("Missing campaignId in payload");
					continue;
				}
				await submitActionFlow(notion, campaignId, characterId, sourceKey);
			}
		},
	});
}

// ─────────────────────────────────────────────────────────────────────────
// endSession — WEBHOOK
// Fired by the "End Session" button. Generates a recap and writes it as a new child page.
// ─────────────────────────────────────────────────────────────────────────
worker.webhook("endSession", {
	title: "End Session & Generate Recap",
	description: "Generates a 'Previously on...' recap for the campaign and appends it as a new page.",
	execute: async (events, { notion }) => {
		for (const event of events) {
			const body = event.body as any;
			console.log("endSession webhook body:", JSON.stringify(body));

			const campaignId = extractCampaignId(body);
			if (!campaignId) continue;

			const rowPage = await notion.pages.retrieve({ page_id: campaignId });
			const row = parseCampaignRow(rowPage);
			const state = JSON.parse(row.characterSheetsJSON || "{}") as CampaignState;
			const log = JSON.parse(row.narrativeLogJSON || "[]") as Turn[];

			const userMessage = `Campaign name: ${row.name}\n\nQuest hook: ${state.quest?.hook ?? "(unknown)"}\n\nCharacters:\n${(state.characters ?? []).map((c) => `- ${c.name} (${c.role})`).join("\n")}\n\nTurn log:\n${log.map((t) => `Turn ${t.turnNumber} (${t.characterId}): ${t.action}\n→ ${t.narrative}`).join("\n\n")}`;

			const recapMarkdown = await callClaude({ system: RECAP_SYSTEM, user: userMessage, maxTokens: 2000 });

			const recapBlocks = recapMarkdown.split(/\n\n+/).map((para) => {
				if (para.startsWith("# ")) {
					return { object: "block", type: "heading_1", heading_1: { rich_text: [{ type: "text", text: { content: para.slice(2) } }] } } as any;
				}
				if (para.startsWith("## ")) {
					return { object: "block", type: "heading_2", heading_2: { rich_text: [{ type: "text", text: { content: para.slice(3) } }] } } as any;
				}
				if (para.startsWith("- ") || para.startsWith("* ")) {
					return { object: "block", type: "bulleted_list_item", bulleted_list_item: { rich_text: [{ type: "text", text: { content: para.slice(2) } }] } } as any;
				}
				return { object: "block", type: "paragraph", paragraph: { rich_text: [{ type: "text", text: { content: para } }] } } as any;
			});

			await notion.pages.create({
				parent: { type: "page_id", page_id: campaignId },
				properties: {
					title: { title: [{ type: "text", text: { content: `Previously on ${row.name}` } }] },
				},
				children: recapBlocks,
			});

			await updateCampaignRow(notion, campaignId, { status: "Ended" });

			await appendNarrativeBlock(notion, campaignId, {
				speaker: "🎬 Session ended",
				body: "Recap page created above. Status set to Ended.",
			});
		}
	},
});

// ─────────────────────────────────────────────────────────────────────────
// helpers
// ─────────────────────────────────────────────────────────────────────────
type DMResponse = {
	needsCheck: boolean;
	stat?: string;
	target?: number;
	narrative: string;
	successNarrative?: string;
	failureNarrative?: string;
};

function renderTurnPrompt(args: {
	state: CampaignState;
	log: Turn[];
	character: Character;
	action: string;
}): string {
	const { state, log, character, action } = args;
	const sheets = state.characters.map((c) => {
		const statBlock = c.stats.map((s) => `  ${s.name}: ${s.value} (${s.flavor})`).join("\n");
		return `${c.name} (${c.role}):\n${statBlock}\n  Backstory: ${c.backstory}`;
	}).join("\n\n");

	const recentTurns = log.slice(-6).map((t) => {
		const checkLine = t.statCheck ? ` [${t.statCheck.stat} check vs DC ${t.statCheck.target}: rolled ${t.statCheck.roll}, ${t.statCheck.success ? "success" : "failure"}]` : "";
		return `Turn ${t.turnNumber} — ${t.characterId} did: "${t.action}"${checkLine}\n→ ${t.narrative}`;
	}).join("\n\n");

	return `# Quest
${state.quest.hook}

Setting: ${state.quest.setting}
Win condition: ${state.quest.winCondition}

# Character sheets
${sheets}

# Recent turns
${recentTurns || "(no prior turns — this is the first action)"}

# Current turn
${character.name} (id: ${character.id}) acts: "${action}"

Generate the DM response now. Use stats from ${character.name}'s sheet exactly as named.`;
}
