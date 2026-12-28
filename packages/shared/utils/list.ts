const AND_LIST = new Intl.ListFormat("nb", { type: "conjunction" });
const OR_LIST = new Intl.ListFormat("nb", { type: "disjunction" });

export function andList(items: readonly string[]): string {
	return AND_LIST.format(items);
}

export function orList(items: readonly string[]): string {
	return OR_LIST.format(items);
}
