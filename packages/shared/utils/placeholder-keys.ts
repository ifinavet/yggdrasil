export function buildPlaceholderKeys(prefix: string, count: number): readonly string[] {
	return Array.from({ length: count }, (_, position) => `${prefix}-${position}`);
}
