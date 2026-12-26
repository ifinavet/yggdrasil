import { v } from "convex/values";

export function literalUnion<T extends string>(values: readonly [T, ...T[]]) {
	return v.union(...values.map((value) => v.literal(value)));
}
