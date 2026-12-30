import { hasSearchWords, matchesSearch, buildNameKey } from "@workspace/shared/utils";

export type SearchSelectItem = {
	readonly id: string;
	readonly label: string;
	readonly image?: string;
	readonly description?: string;
	readonly disabledReason?: string;
};

export function filterSearchItems(
	items: readonly SearchSelectItem[],
	query: string,
): readonly SearchSelectItem[] {
	if (!hasSearchWords(query)) return items;
	return items.filter((item) => matchesSearch([item.label, item.description ?? ""], query));
}

export function createLatestGate(): () => () => boolean {
	let latest = 0;
	return () => {
		const ticket = ++latest;
		return () => ticket === latest;
	};
}

export function getCreatableName(items: readonly SearchSelectItem[], query: string): string | null {
	const name = query.trim().replace(/\s+/g, " ");
	const key = buildNameKey(name);
	if (!key || items.some((item) => buildNameKey(item.label) === key)) return null;
	return name;
}
