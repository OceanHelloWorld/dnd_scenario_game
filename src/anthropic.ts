import Anthropic from "@anthropic-ai/sdk";

const MODEL = "claude-sonnet-4-6";

let client: Anthropic | null = null;
function getClient(): Anthropic {
	if (!client) {
		const apiKey = process.env.ANTHROPIC_API_KEY;
		if (!apiKey) {
			throw new Error("ANTHROPIC_API_KEY is not set. Add it to .env (local) or run `ntn workers env push` (deployed).");
		}
		client = new Anthropic({ apiKey });
	}
	return client;
}

export async function callClaude(opts: {
	system: string;
	user: string;
	maxTokens?: number;
}): Promise<string> {
	const response = await getClient().messages.create({
		model: MODEL,
		max_tokens: opts.maxTokens ?? 2048,
		system: opts.system,
		messages: [{ role: "user", content: opts.user }],
	});
	const block = response.content[0];
	if (!block || block.type !== "text") {
		throw new Error(`Unexpected Claude response shape: ${JSON.stringify(response.content).slice(0, 200)}`);
	}
	return block.text;
}

export function parseJsonResponse<T>(raw: string): T {
	const trimmed = raw.trim();
	const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
	const candidate = fenced ? fenced[1] : trimmed;
	try {
		return JSON.parse(candidate) as T;
	} catch (err) {
		throw new Error(`Claude returned non-JSON: ${candidate.slice(0, 300)}`);
	}
}
