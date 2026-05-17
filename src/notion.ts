import type { Client } from "@notionhq/client";

type Notion = Client;

export function extractMentionedPageIds(richText: unknown): string[] {
	if (!Array.isArray(richText)) return [];
	const ids: string[] = [];
	for (const rt of richText) {
		if (rt?.type === "mention" && rt.mention?.type === "page") {
			const id = rt.mention.page?.id;
			if (id) ids.push(id);
		}
	}
	return ids;
}

export function plainText(richText: unknown): string {
	if (!Array.isArray(richText)) return "";
	return richText.map((rt: any) => rt.plain_text ?? "").join("");
}

export async function fetchPageAsMarkdown(notion: Notion, pageId: string): Promise<{ title: string; markdown: string }> {
	const page: any = await notion.pages.retrieve({ page_id: pageId });
	const titleProp = Object.values(page.properties ?? {}).find((p: any) => p.type === "title") as any;
	const title = plainText(titleProp?.title);

	const blocks: any[] = [];
	let cursor: string | undefined = undefined;
	do {
		const res: any = await notion.blocks.children.list({ block_id: pageId, start_cursor: cursor, page_size: 100 });
		blocks.push(...res.results);
		cursor = res.has_more ? res.next_cursor : undefined;
	} while (cursor);

	const markdown = blocks.map(blockToMarkdown).filter(Boolean).join("\n\n");
	return { title, markdown };
}

function blockToMarkdown(block: any): string {
	const type = block.type;
	const data = block[type];
	if (!data) return "";
	switch (type) {
		case "paragraph":
			return plainText(data.rich_text);
		case "heading_1":
			return `# ${plainText(data.rich_text)}`;
		case "heading_2":
			return `## ${plainText(data.rich_text)}`;
		case "heading_3":
			return `### ${plainText(data.rich_text)}`;
		case "bulleted_list_item":
			return `- ${plainText(data.rich_text)}`;
		case "numbered_list_item":
			return `1. ${plainText(data.rich_text)}`;
		case "to_do":
			return `- [${data.checked ? "x" : " "}] ${plainText(data.rich_text)}`;
		case "code":
			return `\`\`\`${data.language ?? ""}\n${plainText(data.rich_text)}\n\`\`\``;
		case "quote":
			return `> ${plainText(data.rich_text)}`;
		case "divider":
			return "---";
		default:
			return "";
	}
}

export async function appendNarrativeBlock(notion: Notion, pageId: string, opts: {
	speaker: string;
	body: string;
}): Promise<void> {
	const paragraphs = opts.body.split(/\n\n+/);
	await notion.blocks.children.append({
		block_id: pageId,
		children: [
			{
				object: "block",
				type: "heading_3",
				heading_3: { rich_text: [{ type: "text", text: { content: opts.speaker } }] },
			} as any,
			...paragraphs.map((p) => ({
				object: "block",
				type: "paragraph",
				paragraph: { rich_text: [{ type: "text", text: { content: p } }] },
			} as any)),
		],
	});
}

// Richer per-turn rendering used during play. The player's action shows as a quote
// (their voice), the dice roll as a colored callout, and the DM narration as paragraphs.
export async function appendTurnBlocks(notion: Notion, pageId: string, opts: {
	turnNumber: number;
	speakerName: string;
	speakerEmoji: string;
	action: string;
	narrative: string;
	statCheck?: { stat: string; target: number; roll: number; success: boolean };
}): Promise<void> {
	const children: any[] = [];

	// Divider between turns
	children.push({ object: "block", type: "divider", divider: {} });

	// "Turn N — Character Name" heading
	children.push({
		object: "block",
		type: "heading_3",
		heading_3: {
			rich_text: [
				{ type: "text", text: { content: `${opts.speakerEmoji} ` } },
				{ type: "text", text: { content: `Turn ${opts.turnNumber} — ${opts.speakerName}` }, annotations: { bold: true } as any },
			],
		},
	});

	// Player action as a quote
	children.push({
		object: "block",
		type: "quote",
		quote: {
			rich_text: [{ type: "text", text: { content: opts.action }, annotations: { italic: true } as any }],
		},
	});

	// Dice roll as a colored callout (green=success, red=failure)
	if (opts.statCheck) {
		const { stat, target, roll, success } = opts.statCheck;
		children.push({
			object: "block",
			type: "callout",
			callout: {
				rich_text: [
					{ type: "text", text: { content: `${success ? "✅" : "❌"} ${stat} check\n` }, annotations: { bold: true } as any },
					{ type: "text", text: { content: `Rolled ${roll} against difficulty ${target} → ${success ? "success" : "failure"}` } },
				],
				icon: { type: "emoji", emoji: success ? "🎲" : "💥" },
				color: success ? "green_background" : "red_background",
			},
		});
	}

	// DM narration as paragraphs
	for (const para of opts.narrative.split(/\n\n+/).filter(Boolean)) {
		children.push({
			object: "block",
			type: "paragraph",
			paragraph: { rich_text: [{ type: "text", text: { content: para } }] },
		});
	}

	await notion.blocks.children.append({ block_id: pageId, children });
}

export type CampaignRow = {
	pageId: string;
	name: string;
	status: string;
	// Legacy single-Sources field (kept for backward compat with old rows).
	sourcesRichText: any[];
	// New per-slot source fields. Each is the raw rich-text array so callers can
	// extract @-mentions just like the legacy Sources field.
	scenarioSourceRichText: any[];
	playerSourcesRichText: any[][]; // index 0 = Player1, ... index 3 = Player4
	// Legacy shared action input.
	action: string;
	// New per-player action inputs. Index 0 = ActionPlayer1, ... index 3 = ActionPlayer4.
	actionPlayers: string[];
	characterSheetsJSON: string;
	narrativeLogJSON: string;
};

export function parseCampaignRow(page: any): CampaignRow {
	const props = page.properties ?? {};
	return {
		pageId: page.id,
		name: plainText(props.Name?.title),
		status: props.Status?.select?.name ?? "",
		sourcesRichText: props.Sources?.rich_text ?? [],
		scenarioSourceRichText: props.ScenarioSource?.rich_text ?? [],
		playerSourcesRichText: [
			props.Player1?.rich_text ?? [],
			props.Player2?.rich_text ?? [],
			props.Player3?.rich_text ?? [],
			props.Player4?.rich_text ?? [],
		],
		action: plainText(props.Action?.rich_text),
		actionPlayers: [
			plainText(props.ActionPlayer1?.rich_text),
			plainText(props.ActionPlayer2?.rich_text),
			plainText(props.ActionPlayer3?.rich_text),
			plainText(props.ActionPlayer4?.rich_text),
		],
		characterSheetsJSON: plainText(props.CharacterSheetsJSON?.rich_text),
		narrativeLogJSON: plainText(props.NarrativeLogJSON?.rich_text),
	};
}

export type CampaignRowPatch = Partial<{
	status: "Setup" | "Playing" | "Ended";
	action: string;
	actionPlayer1: string;
	actionPlayer2: string;
	actionPlayer3: string;
	actionPlayer4: string;
	characterSheetsJSON: string;
	narrativeLogJSON: string;
}>;

export async function updateCampaignRow(notion: Notion, rowPageId: string, patch: CampaignRowPatch): Promise<void> {
	const properties: any = {};
	if (patch.status) properties.Status = { select: { name: patch.status } };
	if (patch.action !== undefined) {
		properties.Action = { rich_text: chunkRichText(patch.action) };
	}
	if (patch.actionPlayer1 !== undefined) {
		properties.ActionPlayer1 = { rich_text: chunkRichText(patch.actionPlayer1) };
	}
	if (patch.actionPlayer2 !== undefined) {
		properties.ActionPlayer2 = { rich_text: chunkRichText(patch.actionPlayer2) };
	}
	if (patch.actionPlayer3 !== undefined) {
		properties.ActionPlayer3 = { rich_text: chunkRichText(patch.actionPlayer3) };
	}
	if (patch.actionPlayer4 !== undefined) {
		properties.ActionPlayer4 = { rich_text: chunkRichText(patch.actionPlayer4) };
	}
	if (patch.characterSheetsJSON !== undefined) {
		properties.CharacterSheetsJSON = { rich_text: chunkRichText(patch.characterSheetsJSON) };
	}
	if (patch.narrativeLogJSON !== undefined) {
		properties.NarrativeLogJSON = { rich_text: chunkRichText(patch.narrativeLogJSON) };
	}
	await notion.pages.update({ page_id: rowPageId, properties });
}

function chunkRichText(text: string): any[] {
	const CHUNK = 2000;
	const chunks: any[] = [];
	for (let i = 0; i < text.length; i += CHUNK) {
		chunks.push({ type: "text", text: { content: text.slice(i, i + CHUNK) } });
	}
	return chunks.length > 0 ? chunks : [{ type: "text", text: { content: "" } }];
}

const CAMPAIGN_COVER_URL = "https://images.unsplash.com/photo-1614149162883-504ce4d13909?w=1500&q=80";
// Unsplash photo by Clint Bustrillos — free license, fits the "ancient parchment / fantasy" vibe.

function statBar(value: number, max = 20): string {
	const filled = Math.max(0, Math.min(max, Math.round((value / max) * 10)));
	return "█".repeat(filled) + "░".repeat(10 - filled);
}

function statTier(value: number): string {
	if (value >= 18) return "🌟";
	if (value >= 15) return "✨";
	if (value >= 10) return "·";
	if (value >= 6) return "⚠️";
	return "💀";
}

export async function setCampaignPageMeta(notion: Notion, campaignRowId: string, opts: { questEmoji?: string } = {}): Promise<void> {
	await notion.pages.update({
		page_id: campaignRowId,
		icon: { type: "emoji", emoji: opts.questEmoji ?? "🎲" } as any,
		cover: { type: "external", external: { url: CAMPAIGN_COVER_URL } } as any,
	});
}

export async function writeCampaignIntro(notion: Notion, campaignRowId: string, opts: {
	hook: string;
	setting: string;
	winCondition: string;
	characters: { id: string; name: string; role: string; emoji: string; stats: { name: string; value: number; flavor: string }[]; backstory: string }[];
}): Promise<void> {
	await setCampaignPageMeta(notion, campaignRowId, { questEmoji: "🎲" });

	const blocks: any[] = [];

	// Quest hook — big red callout
	blocks.push({
		object: "block",
		type: "callout",
		callout: {
			rich_text: [
				{ type: "text", text: { content: "ACTIVE QUEST\n" }, annotations: { bold: true } as any },
				{ type: "text", text: { content: opts.hook } },
			],
			icon: { type: "emoji", emoji: "⚔️" },
			color: "red_background",
		},
	});

	// Setting
	blocks.push({
		object: "block",
		type: "quote",
		quote: {
			rich_text: [
				{ type: "text", text: { content: "🌍 " } },
				{ type: "text", text: { content: opts.setting }, annotations: { italic: true } as any },
			],
		},
	});

	// Win condition — green callout
	blocks.push({
		object: "block",
		type: "callout",
		callout: {
			rich_text: [
				{ type: "text", text: { content: "OBJECTIVE\n" }, annotations: { bold: true } as any },
				{ type: "text", text: { content: opts.winCondition } },
			],
			icon: { type: "emoji", emoji: "🎯" },
			color: "green_background",
		},
	});

	// Rules — toggle so it doesn't clutter the play area
	blocks.push({
		object: "block",
		type: "toggle",
		toggle: {
			rich_text: [{ type: "text", text: { content: "📜 How to play (click to expand)" }, annotations: { bold: true } as any }],
			children: [
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "Each player has their own input field at the top of this row: " } }, { type: "text", text: { content: "ActionPlayer1" }, annotations: { code: true } as any }, { type: "text", text: { content: ", " } }, { type: "text", text: { content: "ActionPlayer2" }, annotations: { code: true } as any }, { type: "text", text: { content: ", and so on. Type your move in YOUR field." } }] } } as any,
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "Click your matching button — " } }, { type: "text", text: { content: "SubmitAsPlayer1" }, annotations: { bold: true } as any }, { type: "text", text: { content: " reads " } }, { type: "text", text: { content: "ActionPlayer1" }, annotations: { code: true } as any }, { type: "text", text: { content: ", and so on. The wrong-turn mistake is impossible." } }] } } as any,
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "The DM will judge whether your action needs a stat check. If so, it rolls a d20 + (your stat – 10) against a difficulty target." } }] } } as any,
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "The result is appended below The Story. Take turns. Be brave. Embrace failure." } }] } } as any,
				{ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: "When the quest is resolved (success, failure, or cliffhanger), click " } }, { type: "text", text: { content: "EndSession" }, annotations: { bold: true } as any }, { type: "text", text: { content: " to generate a recap page." } }] } } as any,
				{ object: "block", type: "callout", callout: {
					rich_text: [{ type: "text", text: { content: "💡 Tip: short, specific actions get better narration than vague ones. \"Greps the access logs for connection spikes\" beats \"Debugs.\"" } }],
					icon: { type: "emoji", emoji: "💡" },
					color: "yellow_background",
				} } as any,
			],
		},
	});

	blocks.push({ object: "block", type: "divider", divider: {} });

	// Party heading
	blocks.push({
		object: "block",
		type: "heading_2",
		heading_2: { rich_text: [{ type: "text", text: { content: "⚔️ The Party" } }] },
	});

	// Characters as colored columns-of-callouts
	const cardColors = ["blue_background", "purple_background", "orange_background", "pink_background"] as const;
	let cardIdx = 0;
	for (const c of opts.characters) {
		const cardColor = cardColors[cardIdx++ % cardColors.length];

		// Character header card
		blocks.push({
			object: "block",
			type: "callout",
			callout: {
				rich_text: [
					{ type: "text", text: { content: `${c.name}\n` }, annotations: { bold: true } as any },
					{ type: "text", text: { content: c.role }, annotations: { italic: true } as any },
				],
				icon: { type: "emoji", emoji: c.emoji || "🧙" },
				color: cardColor,
			},
		});

		// Backstory quote
		blocks.push({
			object: "block",
			type: "quote",
			quote: {
				rich_text: [{ type: "text", text: { content: c.backstory }, annotations: { italic: true } as any }],
			},
		});

		// Stat sheet — toggle so each stat is inspectable but doesn't dominate the page
		blocks.push({
			object: "block",
			type: "toggle",
			toggle: {
				rich_text: [{ type: "text", text: { content: `${c.emoji || "🎲"} Stat sheet (${c.stats.length} stats)` }, annotations: { bold: true } as any }],
				children: c.stats.map((s) => ({
					object: "block",
					type: "paragraph",
					paragraph: {
						rich_text: [
							{ type: "text", text: { content: `${statTier(s.value)}  ` } },
							{ type: "text", text: { content: s.name.padEnd(28) }, annotations: { bold: true } as any },
							{ type: "text", text: { content: `  ${statBar(s.value)}  ${s.value}/20\n` }, annotations: { code: true } as any },
							{ type: "text", text: { content: `       ${s.flavor}` }, annotations: { italic: true, color: "gray" as any } as any },
						],
					},
				} as any)),
			},
		});
	}

	blocks.push({ object: "block", type: "divider", divider: {} });

	// Per-player "take your turn" instruction block — auto-generated so players
	// always know which property maps to which Submit button.
	blocks.push({
		object: "block",
		type: "heading_3",
		heading_3: { rich_text: [{ type: "text", text: { content: "▶ Take your turn" } }] },
	});
	const playerColors = ["blue_background", "purple_background", "orange_background", "pink_background"] as const;
	opts.characters.forEach((c, idx) => {
		const N = idx + 1;
		blocks.push({
			object: "block",
			type: "callout",
			callout: {
				rich_text: [
					{ type: "text", text: { content: `Player ${N} — ${c.name}\n` }, annotations: { bold: true } as any },
					{ type: "text", text: { content: "Type your move in " } },
					{ type: "text", text: { content: `ActionPlayer${N}` }, annotations: { code: true, bold: true } as any },
					{ type: "text", text: { content: " (at the top of this row), then click " } },
					{ type: "text", text: { content: `SubmitAsPlayer${N}` }, annotations: { bold: true } as any },
					{ type: "text", text: { content: "." } },
				],
				icon: { type: "emoji", emoji: c.emoji || "🎲" },
				color: playerColors[idx % playerColors.length] as any,
			},
		});
	});

	blocks.push({ object: "block", type: "divider", divider: {} });

	// The Story heading + scene-setter
	blocks.push({
		object: "block",
		type: "heading_2",
		heading_2: { rich_text: [{ type: "text", text: { content: "📜 The Story" } }] },
	});
	blocks.push({
		object: "block",
		type: "paragraph",
		paragraph: {
			rich_text: [{ type: "text", text: { content: "Each turn will be appended below as you and your party act." }, annotations: { italic: true, color: "gray" as any } as any }],
		},
	});

	await notion.blocks.children.append({ block_id: campaignRowId, children: blocks });
}
