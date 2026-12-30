import { type StoredValue, useStoredState } from "@workspace/ui/hooks/use-stored-state";

export const CORNERS = {
	"top-left": "Øverst til venstre",
	"top-right": "Øverst til høyre",
	"bottom-left": "Nederst til venstre",
	"bottom-right": "Nederst til høyre",
} as const;

export type Corner = keyof typeof CORNERS;

export const CORNER_KEY = "assistant-corner";
const DEFAULT_CORNER: Corner = "bottom-right";

const isCorner = (value: string): value is Corner => Object.hasOwn(CORNERS, value);

const STORED_CORNER: StoredValue<Corner> = {
	key: CORNER_KEY,
	fallback: DEFAULT_CORNER,
	parse: (entry) => (isCorner(entry) ? entry : DEFAULT_CORNER),
	serialize: String,
};

export const useCorner = () => useStoredState(STORED_CORNER);
