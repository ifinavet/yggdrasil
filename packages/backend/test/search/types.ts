import type { Area } from "../../convex/assistant/scope";

export type Collection = Area | "resources";

export const WORDINGS = ["same", "inflected", "synonym", "description"] as const;

export type Wording = (typeof WORDINGS)[number];

export type Document = Readonly<{
	id: string;
	collection: Collection;
	title: string;
	path: string;
	text: string;
	modifiedAt: number;
}>;

export type Subject = Readonly<{
	id: string;
	collection: Collection;
	title: string;
	folder?: string;
	text: string;
	wording: Wording;
	question: string;
}>;
