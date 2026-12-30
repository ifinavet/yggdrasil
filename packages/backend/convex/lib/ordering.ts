export function isCompleteOrdering<Id extends string>(
	ids: readonly Id[],
	rows: readonly { _id: Id }[],
) {
	const uniqueIds = new Set(ids);
	return (
		ids.length === rows.length &&
		uniqueIds.size === ids.length &&
		rows.every(({ _id }) => uniqueIds.has(_id))
	);
}
