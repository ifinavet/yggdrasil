import { format, isValid, parse } from "date-fns";
import Papa from "papaparse";
import { z } from "zod";
import { isIsoDate } from "../time";

export const MAX_ARCHIVED_MEETINGS = 500;

const DATE_FORMATS = ["yyyy-MM-dd", "dd.MM.yyyy"];
const DOC_ID = /\/d\/([\w-]{20,})/;

const optionalText = z
	.string()
	.trim()
	.max(120, "Teksten kan ha høyst 120 tegn.")
	.transform((text) => text || undefined)
	.optional();

const people = z
	.array(z.string().trim().min(1).max(120, "Teksten kan ha høyst 120 tegn."))
	.transform((names) => (names.length > 0 ? names : undefined))
	.optional();

const archivedMeetingSchema = z.object({
	date: z.string().refine(isIsoDate, "Datoen må være som 24.11.2026."),
	secretaries: people,
	chairs: people,
	docId: z.string().regex(/^[\w-]{20,}$/, "Lenken må gå til et dokument i Google Docs."),
	name: optionalText,
});

export const archivedMeetingsSchema = z
	.array(archivedMeetingSchema)
	.min(1, "Lim inn minst ett møte.");

export type ArchivedMeeting = z.infer<typeof archivedMeetingSchema>;

function isoDate(text: string) {
	const date = DATE_FORMATS.map((pattern) => parse(text, pattern, new Date(0))).find(isValid);
	return date ? format(date, "yyyy-MM-dd") : "";
}

function splitPeople(cell = "") {
	return cell
		.split(",")
		.map((name) => name.trim())
		.filter(Boolean);
}

export function parseArchivedMeetings(text: string): {
	meetings: ArchivedMeeting[];
	problems: string[];
} {
	const { data, errors } = Papa.parse<string[]>(text.trim(), { skipEmptyLines: "greedy" });
	const unquoted = new Set(errors.filter(({ type }) => type === "Quotes").map(({ row }) => row));
	const rows = data.map(([date = "", secretaries, chairs, link = "", name]) =>
		archivedMeetingSchema.safeParse({
			date: isoDate(date.trim()),
			secretaries: splitPeople(secretaries),
			chairs: splitPeople(chairs),
			docId: DOC_ID.exec(link)?.[1] ?? "",
			name,
		}),
	);
	return {
		meetings: rows.flatMap(({ data: meeting }) => meeting ?? []),
		problems: rows.flatMap(({ error }, index) => {
			const problem = unquoted.has(index)
				? "Anførselstegnene går ikke opp."
				: error?.issues[0]?.message;
			return problem ? [`Rad ${index + 1}: ${problem}`] : [];
		}),
	};
}
