export const featureFlags = {
	assistant: {
		uiEnabled: false,
	},
	food: {
		uiEnabled: false,
	},
};

export const browserOptInKeys = {
	assistantPreview: "assistant-preview",
	foodPreview: "food-preview",
} as const;

export type BrowserOptIn = keyof typeof browserOptInKeys;

export type GatedFeature = keyof typeof featureFlags;

export const featurePreviewOptIns = {
	assistant: "assistantPreview",
	food: "foodPreview",
} as const satisfies Record<GatedFeature, BrowserOptIn>;
