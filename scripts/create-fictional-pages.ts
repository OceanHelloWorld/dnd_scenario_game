/**
 * Run with:  npx tsx scripts/create-fictional-pages.ts
 *
 * Creates five fictional Notion pages under the parent page (Workplace D&D —
 * Hackathon Demo). Use them as source material for new Campaigns:
 *
 *   - "Ivan Zhao — Resume (fictional)" — satirical CEO resume example, to
 *     demonstrate resume-as-character-source for any future campaign.
 *   - "Leadership Crisis: The 96-Hour Removal of the CEO" — fictional retro
 *     of the OpenAI Nov-2023 board episode, usable as a scenario seed.
 *   - "Sam Altman — Resume (fictional)" — character source.
 *   - "Greg Brockman — Resume (fictional)" — character source.
 *   - "Ilya Sutskever — Resume (fictional)" — character source.
 *
 * All five pages are clearly labeled FICTIONAL SATIRE FOR GAME PURPOSES.
 *
 * Idempotent in spirit: re-running creates fresh copies (won't dedupe by title).
 * Delete previous copies manually if you re-run.
 */
import { Client } from "@notionhq/client";
import fs from "node:fs";
import path from "node:path";

const PARENT_PAGE_ID = "362f0dd2-6dc1-81fc-b18e-cda136375b63";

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

// ───── block helpers ─────
const h1 = (text: string): any => ({ object: "block", type: "heading_1", heading_1: { rich_text: [{ type: "text", text: { content: text } }] } });
const h2 = (text: string): any => ({ object: "block", type: "heading_2", heading_2: { rich_text: [{ type: "text", text: { content: text } }] } });
const h3 = (text: string): any => ({ object: "block", type: "heading_3", heading_3: { rich_text: [{ type: "text", text: { content: text } }] } });
const p = (text: string, italic = false): any => ({ object: "block", type: "paragraph", paragraph: { rich_text: [{ type: "text", text: { content: text }, annotations: italic ? ({ italic: true } as any) : undefined }] } });
const b = (text: string): any => ({ object: "block", type: "bulleted_list_item", bulleted_list_item: { rich_text: [{ type: "text", text: { content: text } }] } });
const num = (text: string): any => ({ object: "block", type: "numbered_list_item", numbered_list_item: { rich_text: [{ type: "text", text: { content: text } }] } });
const div = (): any => ({ object: "block", type: "divider", divider: {} });
const callout = (emoji: string, text: string, color: string = "yellow_background"): any => ({
	object: "block",
	type: "callout",
	callout: {
		rich_text: [{ type: "text", text: { content: text } }],
		icon: { type: "emoji", emoji },
		color,
	},
});
const quote = (text: string): any => ({ object: "block", type: "quote", quote: { rich_text: [{ type: "text", text: { content: text }, annotations: { italic: true } as any }] } });

const FICTIONAL_NOTICE = callout(
	"🎭",
	"FICTIONAL SATIRE FOR GAME PURPOSES. This page parodies a real public figure for use as a tabletop-RPG character source. Strengths, weaknesses, and biographical details are dramatized; nothing here should be taken as a factual claim.",
	"gray_background",
);

// ───── pages ─────

const ivanZhao = {
	title: "Ivan Zhao — Resume (fictional)",
	icon: "🧙",
	blocks: [
		FICTIONAL_NOTICE,
		h2("Title"),
		p("Co-Founder & CEO, Notion Labs Inc."),
		h2("Summary"),
		p("A relentless product perfectionist with an obsessive eye for typography, animation, and the spiritual weight of a good empty page. Spent five years rebuilding Notion from scratch when v1.0 nearly killed the company. Believes software should feel like an extension of thought."),
		h2("Strengths"),
		b("Product taste sharp enough to detect a 2px misalignment from across the room"),
		b("Calm under existential threat (see: 2015 rewrite, 2018 servers melting under viral growth)"),
		b("Hires for fit, retains for vision"),
		b("Can quote Marshall McLuhan in a sprint planning meeting"),
		b("Long-game thinking: launched databases six years before AI made them indispensable"),
		h2("Weaknesses"),
		b("Will personally rewrite a button's hover state at 2am the night before a board meeting"),
		b("Loathes shipping anything that isn't pixel-perfect, sometimes at the cost of velocity"),
		b("Resists adding 'AI everywhere' buttons that the market keeps demanding"),
		b("Quiet in large rooms; assumes everyone already understands his vision"),
		b("Will procrastinate on hiring a CFO because 'we'll figure it out'"),
		h2("Notable Achievements"),
		b("Built Notion v2 in a Kyoto loft on a $260k Series A while sleeping on a futon"),
		b("Survived a near-bankruptcy in 2015 by reverting to free-tier-only and laying off everyone but the cofounders"),
		b("Grew Notion from 1M users (2019) to >100M (2025) with zero paid marketing"),
		b("Made 'blocks' a household word in productivity software"),
		b("Personally maintained the Notion design system for the first four years"),
		h2("Background"),
		p("Studied design at the University of British Columbia, was an early Cocoa enthusiast, and was rejected from YC twice before getting in. Cofounded with Simon Last in 2013, moved the team to Tokyo for a year to ship Notion 2.0, returned to SF in 2018. Drinks one matcha latte per writing session; refuses espresso."),
	],
};

const openAiSaga = {
	title: "Leadership Crisis: The 96-Hour Removal of the CEO",
	icon: "🔥",
	blocks: [
		FICTIONAL_NOTICE,
		callout(
			"⚠️",
			"TL;DR — On November 17, 2023, the OpenAI board fired CEO Sam Altman without warning. Within 96 hours, after a mass employee petition, a Microsoft job offer to Sam, and a board reversal, Sam was reinstated. This is a fictionalized postmortem of how a six-person board nearly destroyed a $90B company and what it taught us about governance, communication, and the limits of 'trust the process.'",
			"red_background",
		),
		h2("Timeline"),
		num("Day 0 (Nov 17, 12:28pm PT): Sam summoned to a Google Meet by Chief Scientist Ilya Sutskever. Told he is fired. No public reason given beyond 'he was not consistently candid in his communications.'"),
		num("Day 0 (1:00pm PT): Greg Brockman, President, removed from the board (but not fired). Hours later, Greg resigns in solidarity. Several senior researchers follow."),
		num("Day 0 (evening): Microsoft CEO Satya Nadella is informed ten minutes before the public announcement. He is furious."),
		num("Day 1: A blog post from the board explains Sam's removal in vague terms. Investors learn from Twitter. Internal Slack becomes a wildfire."),
		num("Day 2: Microsoft offers Sam and Greg roles to lead 'a new AI research group' inside Microsoft. Nearly all OpenAI engineers signal they will follow."),
		num("Day 3 (Nov 20): A letter signed by 700+ of OpenAI's ~770 employees demands the board resign and Sam be reinstated. Most signatories say they will quit otherwise."),
		num("Day 3 (evening): Ilya Sutskever signs the letter, publicly states 'I deeply regret my participation in the board's actions.'"),
		num("Day 4 (Nov 21): Negotiations. Board reluctantly agrees to step down. Sam returns as CEO with a new board."),
		h2("What broke"),
		b("Governance — a nonprofit-controlled board with no investor representation and unclear bylaws led to a coup-style firing"),
		b("Communication — the board never gave specific examples of Sam's 'lack of candor'; the resulting vacuum was filled with speculation"),
		b("Stakeholder mapping — nobody on the board had modeled Microsoft's, employees', or customers' reactions"),
		b("The board's mandate (AI safety) conflicted with their fiduciary practice (run the company); no framework existed to balance them"),
		b("Information asymmetry — Ilya's read of Sam was based on private incidents the board could not credibly share publicly without harming employees"),
		h2("Stakeholders"),
		h3("Sam Altman — deposed CEO"),
		p("Charismatic, well-networked, master of narrative. Reads Twitter sentiment in real time. Some say too political, too charming."),
		h3("Ilya Sutskever — Chief Scientist, board member"),
		p("Co-led the firing. Brilliant researcher, ideological about AI safety. Visibly conflicted within 48 hours."),
		h3("Greg Brockman — President"),
		p("Sam's closest ally; the company's technical conscience. Resigned immediately in protest."),
		h3("Adam D'Angelo — board member (Quora CEO)"),
		p("On the board for years. Cited the day before the firing as the most stable member."),
		h3("Mira Murati — CTO, briefly interim CEO"),
		p("Tried to mediate; eventually signed the petition."),
		h3("Satya Nadella — Microsoft CEO"),
		p("Built the bridge to Sam landing at Microsoft within hours. Used the moment to lock in a guaranteed seat at the future AI table."),
		h2("Open questions / unresolved tensions"),
		b("Was the board right to act, just terrible at executing it?"),
		b("Can a nonprofit safety mission survive a $90B commercial flywheel?"),
		b("What is 'consistent candor' when the CEO is the company's chief evangelist?"),
		b("Should every board contain at least one operator who has been fired before, just to anticipate this scenario?"),
		div(),
		quote("This document is a fictionalized retrospective intended as scenario seed material for tabletop play. Use it as a quest backdrop; pair with the fictional Sam/Greg/Ilya resumes."),
	],
};

const samAltman = {
	title: "Sam Altman — Resume (fictional)",
	icon: "🎤",
	blocks: [
		FICTIONAL_NOTICE,
		h2("Title"),
		p("CEO, OpenAI (current); ex-President, Y Combinator"),
		h2("Summary"),
		p("A serial founder turned investor turned founder again, with an unusually high 'rate at which people change their minds in his presence.' Sees ahead five years and bets bigger than seems reasonable. Operates by relationship density: collects allies the way other people collect Pokemon cards."),
		h2("Strengths"),
		b("Narrative shaping — can reframe a crisis as inevitable progress in under 90 seconds"),
		b("Stakeholder Tetris — keeps Microsoft, Apple, Saudi PIF, and Congress all feeling like the most important call"),
		b("Long-arc patience — spent 5 years convincing the world that LLMs would matter"),
		b("Mass-coordination — rallied 700 employees in 48 hours to write a petition"),
		b("Pricing — somehow made $20/mo for an AI seem cheap"),
		h2("Weaknesses"),
		b("Reads as 'always selling,' which leaves some unsure when he is being earnest"),
		b("Documentation discipline — famously inconsistent in writing down what was agreed"),
		b("'Trust me, this will work out' is a play he runs too often"),
		b("Allergic to formal governance — boards, bylaws, term sheets — until they bite him"),
		b("Sleep-deprived ambition; visible burnout signs across his last three CEO roles"),
		h2("Notable Achievements"),
		b("Sold Loopt to Green Dot for $43M at age 26"),
		b("President of Y Combinator 2014-2019, oversaw 1500+ startups"),
		b("Cofounded OpenAI in 2015 with a $1B pledge from Elon Musk"),
		b("Negotiated Microsoft's $13B+ deal that defined modern AI commercialization"),
		b("Was fired and rehired as CEO of OpenAI within 96 hours (Nov 2023)"),
		h2("Background"),
		p("Started programming at 8, dropped out of Stanford to start Loopt with his college friend. Raised in Missouri. Famously stockpiles emergency supplies in a Big Sur compound. Drives a Lexus and an old McLaren; the Lexus is the daily driver."),
	],
};

const gregBrockman = {
	title: "Greg Brockman — Resume (fictional)",
	icon: "🛡️",
	blocks: [
		FICTIONAL_NOTICE,
		h2("Title"),
		p("President & Co-Founder, OpenAI"),
		h2("Summary"),
		p("A relentless individual contributor who never quite stopped being one. The kind of engineer who would write production code on his honeymoon (literally — he did). Treats coding the way other people treat meditation."),
		h2("Strengths"),
		b("14-hour focus sessions; outputs more shipped code per week than most teams"),
		b("Loyal beyond reason — stayed at Stripe even when Patrick told him to go start something"),
		b("Pragmatic systems thinker — built much of OpenAI's training infrastructure himself"),
		b("Communicates technical risk clearly to non-technical executives"),
		b("Wedding-vow level commitment to whatever he commits to"),
		h2("Weaknesses"),
		b("Will optimize a side project at the expense of the main one if the side project is more interesting"),
		b("Public speaking — better at one-on-one than at keynotes"),
		b("Trouble delegating; 'I'll just write this myself' is his happy place"),
		b("Has been described as 'Sam's emotional support engineer' — a strength internally but a weakness optically"),
		b("Marriage-of-convenience to OpenAI's mission — his identity is so tied to the company that a board action against Sam feels personal"),
		h2("Notable Achievements"),
		b("Hired at Stripe as employee #4; rose to CTO by age 25"),
		b("Cofounded OpenAI in 2015; remained an active IC even as President"),
		b("Resigned within hours of Sam's firing, then reinstated within 96 hours"),
		b("Got married at the OpenAI office in 2019 with Sam Altman officiating"),
		b("Personally pretrained large chunks of GPT-3 in its earliest experimental form"),
		h2("Background"),
		p("Studied at Harvard, then transferred to MIT, then dropped out. Met Sam through Y Combinator. Has publicly said he plans to work on OpenAI 'until AGI is solved or I die, whichever comes first.'"),
	],
};

const ilyaSutskever = {
	title: "Ilya Sutskever — Resume (fictional)",
	icon: "🧙‍♂️",
	blocks: [
		FICTIONAL_NOTICE,
		h2("Title"),
		p("Co-founder & former Chief Scientist, OpenAI; founder, Safe Superintelligence Inc."),
		h2("Summary"),
		p("A research savant with the moral weight of a deep-thinking philosopher. Has spent two decades convinced AGI is closer than the world is ready for. Quiet, deliberate, occasionally cryptic. Will tweet 'feeling the AGI' and disappear for three months."),
		h2("Strengths"),
		b("Research vision — predicted the deep learning revolution in 2012 when it was still controversial"),
		b("Co-authored AlexNet, the paper that lit the fuse"),
		b("Patient mathematical thinking — can hold an entire model architecture in his head"),
		b("Genuine moral compass — will do what he believes is right even when it costs him personally"),
		b("Hires elite researchers others can't reach"),
		h2("Weaknesses"),
		b("Operational naivety — voted to fire a CEO without modeling what would happen next"),
		b("Trust-stack — gives weight to small private incidents that don't survive public scrutiny"),
		b("Communication overhead — can take 30 minutes to explain a decision that needed 5"),
		b("Idealism vs realism — prefers the 'right' answer to the 'ships fast' one"),
		b("Has been described as 'the most powerful researcher in AI who is not always sure he wants to be'"),
		h2("Notable Achievements"),
		b("Co-authored AlexNet (2012), the paper that started the modern deep learning era"),
		b("Recruited by Google Brain at 26, then poached by OpenAI in 2015 as the company's #1 researcher"),
		b("Co-led the development of GPT-2, GPT-3, GPT-4"),
		b("Voted to remove Sam Altman from the board on Nov 17, 2023; publicly recanted within 72 hours: 'I deeply regret my participation in the board's actions'"),
		b("Founded Safe Superintelligence Inc. in 2024"),
		h2("Background"),
		p("Born in Russia, raised in Israel, PhD from University of Toronto under Geoffrey Hinton. Speaks four languages. Maintains an unfashionable belief that AGI requires more careful alignment than the field is providing."),
	],
};

const PAGES = [ivanZhao, openAiSaga, samAltman, gregBrockman, ilyaSutskever];

async function main() {
	loadEnv();
	const token = process.env.NOTION_API_TOKEN;
	if (!token) {
		console.error("NOTION_API_TOKEN missing from .env");
		process.exit(1);
	}
	const notion = new Client({ auth: token });

	const results: { title: string; id: string; url: string }[] = [];

	for (const page of PAGES) {
		console.log(`Creating "${page.title}"…`);
		const created: any = await notion.pages.create({
			parent: { type: "page_id", page_id: PARENT_PAGE_ID },
			icon: { type: "emoji", emoji: page.icon } as any,
			properties: {
				title: { title: [{ type: "text", text: { content: page.title } }] },
			},
			children: page.blocks,
		});
		results.push({ title: page.title, id: created.id, url: created.url });
		console.log(`  ✓ ${created.id}`);
	}

	console.log("\nDone. Page IDs (copy these for @-mentioning in a Campaigns row):\n");
	for (const r of results) {
		console.log(`  ${r.title}`);
		console.log(`    id:  ${r.id}`);
		console.log(`    url: ${r.url}`);
		console.log("");
	}

	console.log("Next steps:");
	console.log("  1. Create a new Campaigns row, e.g. 'The OpenAI Saga'.");
	console.log("  2. ScenarioSource → @-mention 'Leadership Crisis: The 96-Hour Removal of the CEO'.");
	console.log("  3. Player1 → @-mention 'Sam Altman — Resume (fictional)'.");
	console.log("  4. Player2 → @-mention 'Greg Brockman — Resume (fictional)'.");
	console.log("  5. Player3 → @-mention 'Ilya Sutskever — Resume (fictional)' (optional).");
	console.log("  6. Click StartCampaign.");
	console.log("");
	console.log("To test resume-as-character separately in the existing workplace flow:");
	console.log("  - @-mention 'Ivan Zhao — Resume (fictional)' as Player1 on the existing Outage of Q3 row.");
}

main().catch((e) => {
	console.error("Failed:", e);
	process.exit(2);
});
