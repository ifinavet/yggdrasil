import { ConvexError, type Infer } from "convex/values";
import { z } from "zod";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../functions";
import type { card } from "../schema";

export type Card = Infer<typeof card>;
type Plan = Card & { save: () => Promise<unknown> };

type Definition<Input> = {
	description: string;
	input: z.ZodType<Input>;
	isAllowed: (ctx: QueryCtx, userId: Id<"users">) => boolean | Promise<boolean>;
	plan: (ctx: MutationCtx, input: Input) => Plan | Promise<Plan>;
};

export function defineAction<Input>({ description, input, isAllowed, plan }: Definition<Input>) {
	return {
		description,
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
			const actionPlan = await plan(ctx, parsedInput.data);
			if (actionPlan.changes.length === 0) throw new ConvexError("Dette er slik det allerede er.");
			return actionPlan;
		},
	};
}

export type Action = ReturnType<typeof defineAction>;

export const dateInput = z.iso.date().describe("Dato som ÅÅÅÅ-MM-DD.");
export const timeInput = z.iso.time({ precision: -1 }).describe("Klokkeslett som TT:MM.");

export function requireMatch<Item>(
	matches: readonly Item[],
	formatMatch: (item: Item) => string,
	missingMessage: string,
): Item {
	const [match, ...otherMatches] = matches;
	if (!match) throw new ConvexError(missingMessage);
	if (otherMatches.length > 0)
		throw new ConvexError(
			`Flere passer. Spør brukeren hvilken det gjelder: ${matches.slice(0, 10).map(formatMatch).join("; ")}`,
		);
	return match;
}

export const getChange = (label: string, from: string, to: string) =>
	from === to ? [] : [{ label, from, to }];
