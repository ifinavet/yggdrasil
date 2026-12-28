const AND_LIST = new Intl.ListFormat("nb", { type: "conjunction" });
const OR_LIST = new Intl.ListFormat("nb", { type: "disjunction" });

export function andList(items: readonly string[]): string {
	return AND_LIST.format(items);
}

export function orList(items: readonly string[]): string {
	return OR_LIST.format(items);
}

export function sum<T>(items: readonly T[], pick: (item: T) => number = Number): number {
	return items.reduce((total, item) => total + pick(item), 0);
}

export function orParts(items: readonly string[]) {
	return OR_LIST.formatToParts(items);
}
