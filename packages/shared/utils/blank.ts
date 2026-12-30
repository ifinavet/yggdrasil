export function convertEmptyToUndefined<T extends string>(value: T | ""): T | undefined {
	return value === "" ? undefined : value;
}
