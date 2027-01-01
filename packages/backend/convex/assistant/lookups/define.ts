import { FIRST_INSIGHT_SEMESTER, formatInsightSemester } from "@workspace/shared/insight";
import { formatNokFromOre } from "@workspace/shared/products";
import { DATE_PATTERNS, EVENT_SEMESTERS, formatOsloDate } from "@workspace/shared/time";
import { z } from "zod";
import type { ActionCtx } from "../../functions";

const FIRST_TIMESTAMP = Date.UTC(2010, 0);
const TIME = `${DATE_PATTERNS.numericDate} ${DATE_PATTERNS.time}`;

export const INSIGHT_PATH = "/insight";
export const INSIGHT_START_LABEL = formatInsightSemester(FIRST_INSIGHT_SEMESTER).toLowerCase();
export const ARCHIVE_ORIGIN = "Arrangementene før høsten 2025 er hentet fra Navets arkiv.";
export const ARCHIVE_NOTE = `${ARCHIVE_ORIGIN} De har vurderinger og oppmøte der Navet noterte det, men ikke plasser eller venteliste. Salget fra dem er for det meste anslag fra Navets gamle prislister. Salg per produkt har dem med, men påmeldte, plasser og oppmøte delt på produkt har dem ikke med. attendedPerEvent er hvor mange som kom i snitt på arrangementene der Navet talte (events).`;
export const LISTING_ARCHIVE_NOTE =
	"archivedListings er stillingsannonser fra før høsten 2025, hentet fra Navets arkiv. Prisen på dem er ukjent, og de er ikke med i salget.";

export type LookupResult = Readonly<{
	title: string;
	path: string;
	data: unknown;
	isRestricted?: boolean;
}>;

type Definition<Input> = Readonly<{
	description: string;
	rules?: readonly string[];
	input: z.ZodType<Input>;
	find: (
		ctx: ActionCtx,
		input: Input,
		isChannel: boolean,
	) => Promise<LookupResult | LookupResult[] | string>;
}>;

export type Lookup = Definition<unknown>;

export function defineLookup<Input>({ input, find, ...definition }: Definition<Input>): Lookup {
	return {
		...definition,
		input,
		find: (ctx, args, isChannel) => find(ctx, input.parse(args), isChannel),
	};
}

export const noInput = z.object({});
export const semesterInput = z.object({
	semester: z.enum(EVENT_SEMESTERS),
	year: z.number().int().min(2000).max(2100),
});

function formatValue(key: string, value: unknown) {
	if (value === null || value === "") return undefined;
	if (typeof value !== "number") return value;
	if (/(?:^o|O)re$/.test(key)) return formatNokFromOre(value);
	return value >= FIRST_TIMESTAMP ? formatOsloDate(value, TIME) : value;
}

export function formatData(data: unknown) {
	return Array.isArray(data)
		? data.map((row) => JSON.stringify(row, formatValue)).join("\n")
		: JSON.stringify(data, formatValue);
}
