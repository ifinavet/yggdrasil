import { merge } from "node-diff3";

export function mergeNotes(original: string, saved: string, draft: string) {
	const { conflict, result } = merge(saved.split("\n"), original.split("\n"), draft.split("\n"));
	return conflict ? undefined : result.join("\n");
}
