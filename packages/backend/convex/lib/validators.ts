import { ConvexError, v } from "convex/values";

/** A validator for one of the values in a shared tuple, so the schema and the labels agree. */
export function literalUnion<T extends string>(values: readonly [T, ...T[]]) {
	return v.union(...values.map((value) => v.literal(value)));
}

type Schema<Output> = {
	safeParse(
		value: unknown,
	):
		| { success: true; data: Output }
		| { success: false; error: { issues: readonly { message: string }[] } };
};

export function parseOrThrow<Output>(
	schema: Schema<Output>,
	value: unknown,
	fallback: string,
): Output {
	const result = schema.safeParse(value);
	if (!result.success) throw new ConvexError(result.error.issues[0]?.message ?? fallback);
	return result.data;
}
