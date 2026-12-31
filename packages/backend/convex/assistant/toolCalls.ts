import { formatDay } from "@workspace/shared/time";
import type { Infer } from "convex/values";
import { z } from "zod";
import { removePrivateNumbers } from "../lib/redaction";
import type { ToolOutput } from "./defineTool";
import type { toolCall } from "./schema";
import type { SourceList } from "./sources";

const MAX_DETAIL_LENGTH = 80;
const MAX_LINKS = 5;
const DETAIL_KEYS = [
	"event",
	"about",
	"article",
	"meeting",
	"listing",
	"company",
	"address",
	"subject",
	"order",
	"product",
	"name",
	"title",
	"query",
	"queries",
	"date",
	"path",
];

const isoDate = z.iso.date();

type ToolCall = Infer<typeof toolCall>;
type StreamPart = {
	type: string;
	toolCallId?: string;
	toolName?: string;
	input?: unknown;
	output?: unknown;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

function formatDetail(value: string) {
	const text = removePrivateNumbers(value);
	if (isoDate.safeParse(text).success) return formatDay(text, "longNoYear");
	return text.length > MAX_DETAIL_LENGTH ? `${text.slice(0, MAX_DETAIL_LENGTH)} …` : text;
}

function findDetail(input: unknown, sources: SourceList): string | undefined {
	if (!isRecord(input)) return undefined;
	if (typeof input.number === "number") return sources.get(input.number)?.title;
	const key = DETAIL_KEYS.find((name) => input[name]);
	if (!key) return findDetail(input.input, sources);
	return formatDetail([input[key]].flat().join(", "));
}

function summarizeOutput({ links = [], outcome, isRestricted }: ToolOutput): Partial<ToolCall> {
	return {
		...(links.length > 0 && { links: links.slice(0, MAX_LINKS) }),
		...(links.length > MAX_LINKS && { hiddenLinks: links.length - MAX_LINKS }),
		...(outcome && { outcome }),
		...(isRestricted && { isRestricted }),
	};
}

export class ToolCallLog {
	private readonly calls: ToolCall[] = [];
	private readonly callById = new Map<string, ToolCall>();

	constructor(private readonly sources: SourceList) {}

	record({ type, toolCallId: id, toolName: name, input, output }: StreamPart) {
		if (!id || !name) return false;
		if (type === "tool-call") {
			const call: ToolCall = {
				id: String(this.calls.length + 1),
				name,
				detail: findDetail(input, this.sources),
			};
			this.calls.push(call);
			this.callById.set(id, call);
			return true;
		}
		const call = this.callById.get(id);
		if (!call || (type !== "tool-result" && type !== "tool-error")) return false;
		Object.assign(
			call,
			type === "tool-result" ? summarizeOutput(output as ToolOutput) : { outcome: "failed" },
		);
		return true;
	}

	list() {
		return [...this.calls];
	}
}
