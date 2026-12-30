export function toggleSelection<T>(
	selected: ReadonlySet<T>,
	id: T,
	checked: boolean,
): ReadonlySet<T> {
	const next = new Set(selected);
	if (checked) next.add(id);
	else next.delete(id);
	return next;
}

export function hasSelectedAll<T>(selected: ReadonlySet<T>, ids: readonly T[]) {
	return ids.length > 0 && ids.every((id) => selected.has(id));
}
