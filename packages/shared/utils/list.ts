const AND_LIST = new Intl.ListFormat("nb", { type: "conjunction" });
const OR_LIST = new Intl.ListFormat("nb", { type: "disjunction" });

export function formatList(items: readonly string[]): string {
	return AND_LIST.format(items);
}

export function formatOrList(items: readonly string[]): string {
	return OR_LIST.format(items);
}

export function sum<T>(items: readonly T[], pick: (item: T) => number = Number): number {
	return items.reduce((total, item) => total + pick(item), 0);
}

export function splitOrList(items: readonly string[]) {
	return OR_LIST.formatToParts(items);
}
