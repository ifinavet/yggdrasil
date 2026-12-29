export function formatInitials(name: string, { lastWord = false } = {}): string {
	const words = name.split(/\s+/).filter(Boolean);
	const picked = lastWord && words.length > 2 ? [words[0], words.at(-1)] : words.slice(0, 2);
	return picked.map((word) => word?.charAt(0).toUpperCase() ?? "").join("");
}
