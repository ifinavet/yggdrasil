export function moveItem<T>(items: readonly T[], index: number, offset: number) {
	const reordered = [...items];
	const [item] = reordered.splice(index, 1);
	if (item !== undefined) reordered.splice(index + offset, 0, item);
	return reordered;
}
