export function coversOnce<Id extends string>(ids: readonly Id[], rows: readonly { _id: Id }[]) {
	const given = new Set(ids);
	return (
		ids.length === rows.length &&
		given.size === ids.length &&
		rows.every(({ _id }) => given.has(_id))
	);
}
