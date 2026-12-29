import { useLayoutEffect, useState } from "react";

export const CORNERS = {
	"top-left": "Øverst til venstre",
	"top-right": "Øverst til høyre",
	"bottom-left": "Nederst til venstre",
	"bottom-right": "Nederst til høyre",
} as const;

export type Corner = keyof typeof CORNERS;

export const CORNER_KEY = "assistant-corner";
const DEFAULT_CORNER: Corner = "bottom-right";

const isCorner = (value: string | null): value is Corner =>
	value !== null && Object.hasOwn(CORNERS, value);

function readStoredCorner() {
	try {
		const stored = localStorage.getItem(CORNER_KEY);
		return isCorner(stored) ? stored : DEFAULT_CORNER;
	} catch {
		return DEFAULT_CORNER;
	}
}

export function useCorner() {
	const [corner, setCorner] = useState<Corner>(DEFAULT_CORNER);
	useLayoutEffect(() => setCorner(readStoredCorner()), []);

	function moveCorner(next: Corner) {
		setCorner(next);
		try {
			localStorage.setItem(CORNER_KEY, next);
		} catch {}
	}

	return [corner, moveCorner] as const;
}
