export function normalizeSearch(search: string): string {
	return search.trim().toLocaleLowerCase("nb");
}

export function matchesSearchText(texts: (string | null | undefined)[], search: string): boolean {
	const needle = normalizeSearch(search);
	if (!needle) return true;
	return texts.some((text) => text?.toLocaleLowerCase("nb").includes(needle));
}

export function buildSearchFolds(search: string): { key: string; open: true | undefined } {
	const needle = normalizeSearch(search);
	return { key: needle, open: needle ? true : undefined };
}
