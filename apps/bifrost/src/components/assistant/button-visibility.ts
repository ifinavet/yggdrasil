import { type StoredValue, useStoredState } from "@workspace/ui/hooks/use-stored-state";

export const BUTTON_HIDDEN_KEY = "assistant-button-hidden";

const STORED_BUTTON_HIDDEN: StoredValue<boolean> = {
	key: BUTTON_HIDDEN_KEY,
	fallback: false,
	parse: (entry) => entry === "true",
	serialize: String,
};

export const useButtonHidden = () => useStoredState(STORED_BUTTON_HIDDEN);
