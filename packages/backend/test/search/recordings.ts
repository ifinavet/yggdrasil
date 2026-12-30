import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { AREA_KEYS } from "../../convex/assistant/scope";

const DIRECTORY = join(import.meta.dirname, "recordings");

export const searchCall = z.object({
	queries: z.array(z.string().min(1).max(200)).min(1).max(4),
	area: z.enum(AREA_KEYS).optional(),
});

export type SearchCall = z.infer<typeof searchCall>;

const RECORDINGS = {
	words: z.record(z.string(), z.object({ title: z.string(), words: z.string() })),
	queries: z.record(z.string(), z.object({ question: z.string(), call: searchCall })),
};

type Name = keyof typeof RECORDINGS;
type Recording<Kind extends Name> = z.infer<(typeof RECORDINGS)[Kind]>;

const getPath = (name: Name) => join(DIRECTORY, `${name}.json`);

export const hasRecording = (name: Name) => existsSync(getPath(name));

export const readRecording = <Kind extends Name>(name: Kind) =>
	(hasRecording(name)
		? RECORDINGS[name].parse(JSON.parse(readFileSync(getPath(name), "utf8")))
		: {}) as Recording<Kind>;

export function writeRecording<Kind extends Name>(name: Kind, recording: Recording<Kind>) {
	mkdirSync(DIRECTORY, { recursive: true });
	const sorted = Object.fromEntries(
		Object.entries(recording).sort(([first], [second]) => first.localeCompare(second)),
	);
	writeFileSync(getPath(name), `${JSON.stringify(sorted, null, "\t")}\n`);
}

export const hashRequest = (request: unknown) =>
	createHash("sha256").update(JSON.stringify(request)).digest("hex").slice(0, 16);
