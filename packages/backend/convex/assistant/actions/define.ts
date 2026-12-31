import { buildNameKey, matchesSearch } from "@workspace/shared/utils";
import { ConvexError, type Infer, type ObjectType } from "convex/values";
import { pick } from "convex-helpers";
import { z } from "zod";
import type { Id } from "../../_generated/dataModel";
import type { DeletionReceipt } from "../../deletions/softDelete";
import type { MutationCtx, QueryCtx } from "../../functions";
import type { DraftInput } from "../../mail/drafts";
import type { card, undoFields } from "../schema";

export type Card = Infer<typeof card>;
type Undo = ObjectType<typeof undoFields>;
type Plan = Card &
	(
		| { save: () => Promise<unknown>; saveWithUndo?: never; email?: never }
		| { save?: never; saveWithUndo: () => Promise<Undo>; email?: never }
		| { save?: never; saveWithUndo?: never; email: DraftInput }
	);

type Definition<Input> = {
	description: string;
	input: z.ZodType<Input>;
	isPrivate?: boolean;
	destructiveLabel?: string;
	isAllowed: (ctx: QueryCtx, userId: Id<"users">) => boolean | Promise<boolean>;
	plan: (ctx: MutationCtx, input: Input) => Plan | Promise<Plan>;
};

export function defineAction<Input>({
	description,
	input,
	isPrivate = false,
	destructiveLabel,
	isAllowed,
	plan,
}: Definition<Input>) {
	return {
		description,
		isPrivate,
		destructiveLabel,
		isAllowed,
		describeInput: () => {
			const { properties, required } = z.toJSONSchema(input, {
				io: "input",
				override: ({ jsonSchema }) => {
					jsonSchema.pattern = undefined;
				},
			});
			return { properties, required };
		},
		plan: async (ctx: MutationCtx, rawInput: unknown) => {
			const parsedInput = input.safeParse(rawInput);
			if (!parsedInput.success) throw new ConvexError(z.prettifyError(parsedInput.error));
			const { save, saveWithUndo, email, ...actionCard } = await plan(ctx, parsedInput.data);
			if (actionCard.changes.length === 0) throw new ConvexError("Dette er slik det allerede er.");
			return {
				card: actionCard,
				email,
				save: async (): Promise<Undo> => {
					if (saveWithUndo) return await saveWithUndo();
					await save?.();
					return {};
				},
			};
		},
	};
}

export const allowInternals = () => true;

export type Action = ReturnType<typeof defineAction>;

export const buildDeletionUndo = (receipt: DeletionReceipt | null): Undo =>
	receipt ? { deletion: pick(receipt, ["deletionId", "undoUntil"]) } : {};

export const dateInput = z.iso.date().describe("Dato som ÅÅÅÅ-MM-DD.");
export const timeInput = z.iso.time({ precision: -1 }).describe("Klokkeslett som TT:MM.");

export function requireMatch<Item>(
	matches: readonly Item[],
	formatMatch: (item: Item) => string,
	missingMessage: string,
	ambiguousMessage?: string,
): Item {
	const [match, ...otherMatches] = matches;
	if (!match) throw new ConvexError(missingMessage);
	if (otherMatches.length > 0)
		throw new ConvexError(
			ambiguousMessage ??
				`Flere passer. Spør brukeren hvilken det gjelder: ${matches.slice(0, 10).map(formatMatch).join("; ")}`,
		);
	return match;
}

export function filterByName<Item>(
	items: readonly Item[],
	getNames: (item: Item) => readonly string[],
	name: string,
) {
	const nameKey = name.toLocaleLowerCase("nb");
	const exactMatches = items.filter((item) =>
		getNames(item).some((itemName) => itemName.toLocaleLowerCase("nb") === nameKey),
	);
	return exactMatches.length > 0
		? exactMatches
		: items.filter((item) => matchesSearch(getNames(item), name));
}

export function requireNameMatch<Item>(
	items: readonly Item[],
	getName: (item: Item) => string,
	name: string,
	missingMessage: string,
): Item {
	return requireMatch(
		filterByName(items, (item) => [getName(item)], name),
		getName,
		missingMessage,
	);
}

const splitName = (name: string) =>
	name
		.split(/[\s-]+/)
		.map((part) => buildNameKey(part))
		.filter(Boolean);

function hasNameParts(name: string, parts: readonly string[]) {
	const nameParts = new Set(splitName(name));
	return parts.length > 0 && parts.every((part) => nameParts.has(part));
}

export function requirePersonMatch<Person extends { name: string }>(
	people: readonly Person[],
	name: string,
	missingMessage: string,
	ambiguousMessage?: string,
): Person {
	const exactMatches = people.filter((person) => buildNameKey(person.name) === buildNameKey(name));
	const parts = splitName(name);
	return requireMatch(
		exactMatches.length > 0
			? exactMatches
			: people.filter((person) => hasNameParts(person.name, parts)),
		(person) => person.name,
		missingMessage,
		ambiguousMessage,
	);
}

export const emailInput = z.email().max(254).toLowerCase();

export const buildTextInput = (maxLength: number) => z.string().trim().min(1).max(maxLength);

export const listValues = (values: Readonly<Record<string, string | undefined>>) =>
	Object.entries(values).flatMap(([label, to]) => (to ? [{ label, to }] : []));

export const getChange = (label: string, from: string | undefined, to: string | undefined) =>
	from === to || !to ? [] : [{ label, from: from || undefined, to }];
