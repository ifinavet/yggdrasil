import type { ObjectType } from "convex/values";
import type { Entry } from "./library";
import type { answerFields } from "./schema";

const GOOGLE_LINK = /https:\/\/(?:docs|drive)\.google\.com\/[^\s)>\]"]+/g;
const LINK_DEFINITION = /^[ \t]*\[\d+\]:.*$/gm;
const CITATION = / ?\[(\d+(?:\s*,\s*\d+)*)\](?!\()/g;
const LINK = /\[([^[\]]+)\]\(([^)\s]+)\)?/g;
const LINK_OR_CITATION = new RegExp(`${LINK.source}|${CITATION.source}`, "g");

const MIN_DRAFT_LENGTH = 80;
const UNFINISHED_LINK = /\[[^[\]\n]{0,200}(?:\](?:\([^)\s]{0,500})?)?$/;
const BOLD = "**";

export type AssistantAnswer = ObjectType<typeof answerFields>;

function removeGoogleAccount(text: string) {
	return text.replaceAll(GOOGLE_LINK, (link) => {
		const url = URL.parse(link);
		if (!url) return link;
		url.pathname = url.pathname.replace(/\/u\/\d+(?=\/)/, "");
		for (const name of ["ouid", "usp", "authuser", "pli"]) url.searchParams.delete(name);
		return url.href;
	});
}

export const removeCitations = (answer: string) => answer.replaceAll(CITATION, "");

export function prepareDraft(text: string) {
	const draft = text.replace(UNFINISHED_LINK, "").replace(/(?<![\s*])[\s*]+$/, "");
	if (draft.trim().length < MIN_DRAFT_LENGTH) return null;
	const lastLine = draft.slice(draft.lastIndexOf("\n") + 1);
	return lastLine.split(BOLD).length % 2 === 0 ? draft + BOLD : draft;
}

export class SourceList {
	private readonly entries: Entry[] = [];
	private shown = "";

	get(number: number) {
		return this.entries[number - 1];
	}

	show(entry: Entry) {
		const entryIndex = this.entries.findIndex(({ key }) => key === entry.key);
		const url = removeGoogleAccount(entry.url);
		const number = entryIndex >= 0 ? entryIndex + 1 : this.entries.push({ ...entry, url });
		const heading = `[${number}] ${entry.title} (${entry.detail})`;
		const text = removeGoogleAccount([heading, entry.text].filter(Boolean).join("\n"));
		this.shown += `${text}\n`;
		return { text, link: { title: entry.title, url } };
	}

	citeSources(answer: string): AssistantAnswer {
		const used: Entry[] = [];
		const text = answer
			.replaceAll(LINK_DEFINITION, "")
			.trim()
			.replaceAll(LINK_OR_CITATION, (match, label?: string, url?: string, numbers?: string) => {
				if (label && url) return this.shown.includes(url) ? match : label;
				const cited = (numbers ?? "")
					.split(",")
					.flatMap((number) => this.get(Number(number)) ?? []);
				for (const entry of cited) if (!used.includes(entry)) used.push(entry);
				const labels = cited.map((entry) => `[${used.indexOf(entry) + 1}]`).join("");
				return labels && ` ${labels}`;
			});
		return { text, sources: used.map(({ title, url, detail }) => ({ title, url, detail })) };
	}
}
