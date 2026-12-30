import { z } from "zod";
import { AREA_KEYS } from "../../convex/assistant/scope";

export const WORDINGS = ["same", "inflected", "synonym", "description"] as const;

export const subject = z
	.object({
		id: z.string(),
		collection: z.enum([...AREA_KEYS, "resources"]),
		title: z.string(),
		folder: z.string().optional(),
		text: z.string(),
		wording: z.enum(WORDINGS),
		question: z.string(),
	})
	.readonly();

export type Subject = z.infer<typeof subject>;
export type Collection = Subject["collection"];

export type Document = Readonly<{
	id: string;
	collection: Collection;
	title: string;
	path: string;
	text: string;
	modifiedAt: number;
}>;
