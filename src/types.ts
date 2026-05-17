export type Stat = {
	name: string;
	value: number;
	flavor: string;
};

export type Character = {
	id: string; // lowercase first-name slug, e.g. "alice", "priya"
	name: string;
	role: string;
	emoji: string;
	stats: Stat[];
	backstory: string;
	sourcePageId?: string;
};

export type Quest = {
	hook: string;
	setting: string;
	winCondition: string;
	acts: string[];
};

export type Turn = {
	turnNumber: number;
	characterId: string;
	action: string;
	narrative: string;
	statCheck?: {
		stat: string;
		target: number;
		roll: number;
		success: boolean;
	};
};

export type CampaignState = {
	quest: Quest;
	characters: Character[];
};
