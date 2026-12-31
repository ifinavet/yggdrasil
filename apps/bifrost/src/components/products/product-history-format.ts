import type { Doc } from "@workspace/backend/convex/dataModel";
import {
	formatNokFromOre,
	formatVolumeTier,
	PRODUCT_CATEGORY_LABELS,
	type ProductCategory,
	type VolumeTier,
} from "@workspace/shared/products";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { pluralize } from "@workspace/shared/utils";

type ProductChange = Doc<"productChanges">;
type ProductChangeAction = ProductChange["action"];
type FieldChange = ProductChange["changes"][number];

export type ProductChangeEntry = {
	key: string;
	description: string;
	diff?: { before?: string; after: string };
};

const SYSTEM_AUTHOR = "Navet";
const SYSTEM_INITIALS = "NV";
const EMPTY_VALUE = "tom";

const ACTION_DESCRIPTIONS: Record<Exclude<ProductChangeAction, "updated" | "assigned">, string> = {
	created: "opprettet produktet",
	archived: "arkiverte produktet",
	restored: "gjenopprettet produktet",
	reordered: "flyttet produktet",
};

const FIELD_NAMES: Record<string, string> = {
	name: "navn",
	shortDescription: "kort beskrivelse",
	longDescription: "lang beskrivelse",
	category: "kategori",
	unitPriceOre: "pris",
	vatRate: "mva",
	volumeTiers: "mengderabatter",
	startupPriceOre: "pris for oppstartsbedrifter",
	maxStudents: "maks studenter",
};

const UNDIFFED_FIELDS = new Set(["shortDescription", "longDescription"]);

function formatParsedValue(field: string, value: unknown): string {
	switch (field) {
		case "unitPriceOre":
		case "startupPriceOre":
			return formatNokFromOre(value as number);
		case "vatRate":
			return `${value as number} %`;
		case "sortOrder":
			return String((value as number) + 1);
		case "category":
			return PRODUCT_CATEGORY_LABELS[value as ProductCategory];
		case "active":
			return value ? "Aktiv" : "Arkivert";
		case "volumeTiers":
			return (value as VolumeTier[]).map((tier) => formatVolumeTier(tier)).join(", ");
		default:
			return typeof value === "string" ? value : JSON.stringify(value);
	}
}

export function formatChangeValue(field: string, raw: string | undefined) {
	if (raw === undefined) return EMPTY_VALUE;
	const formatted = formatParsedValue(field, JSON.parse(raw));
	return formatted === "" ? EMPTY_VALUE : formatted;
}

function toDiff({ field, before, after }: FieldChange) {
	return {
		before: before === undefined ? undefined : formatChangeValue(field, before),
		after: formatChangeValue(field, after),
	};
}

function countAssignedEvents(changes: readonly FieldChange[]) {
	const assignedEventsValue = changes.find((change) => change.field === "assignedEvents")?.after;
	return assignedEventsValue === undefined ? 0 : (JSON.parse(assignedEventsValue) as number);
}

export function buildProductChangeEntries(
	action: ProductChangeAction,
	changes: readonly FieldChange[],
): ProductChangeEntry[] {
	switch (action) {
		case "updated":
			return changes.map((change) => ({
				key: change.field,
				description: `endret ${FIELD_NAMES[change.field] ?? change.field}`,
				diff: UNDIFFED_FIELDS.has(change.field) ? undefined : toDiff(change),
			}));
		case "assigned": {
			const count = countAssignedEvents(changes);
			return [
				{
					key: action,
					description: `merket ${pluralize(count, "arrangement", "arrangementer")} med produktet`,
				},
			];
		}
		case "reordered": {
			const sortOrder = changes.find((change) => change.field === "sortOrder");
			return [
				{
					key: action,
					description: ACTION_DESCRIPTIONS.reordered,
					diff: sortOrder && toDiff(sortOrder),
				},
			];
		}
		default:
			return [{ key: action, description: ACTION_DESCRIPTIONS[action] }];
	}
}

export function formatAuthor(name: string | null) {
	return name ?? SYSTEM_AUTHOR;
}

export function formatAuthorInitials(name: string | null) {
	if (name === null) return SYSTEM_INITIALS;
	const words = name.trim().split(/\s+/);
	const firstInitial = words[0]?.[0] ?? "";
	const lastInitial = words.length > 1 ? (words.at(-1)?.[0] ?? "") : "";
	return `${firstInitial}${lastInitial}`.toUpperCase();
}

export function formatChangeTime(time: number) {
	return `${formatOsloDate(time, DATE_PATTERNS.numericDate)} kl. ${formatOsloDate(time, DATE_PATTERNS.time)}`;
}
