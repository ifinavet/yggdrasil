import { clamp } from "@workspace/shared/utils";
import { type StoredValue, useStoredState } from "@workspace/ui/hooks/use-stored-state";
import type { CSSProperties } from "react";
import { z } from "zod";

export type Size = Readonly<{ width: number; height: number }>;

export const SIZE_KEY = "assistant-size";
export const DEFAULT_SIZE: Size = { width: 25, height: 36.25 };
const MIN_SIZE: Size = { width: 20, height: 28 };
const AREA_MARGIN = 2;

const sizeSchema = z.object({ width: z.number().positive(), height: z.number().positive() });

const STORED_SIZE: StoredValue<Size> = {
	key: SIZE_KEY,
	fallback: DEFAULT_SIZE,
	parse: (entry) => sizeSchema.parse(JSON.parse(entry)),
	serialize: (size) => JSON.stringify(size),
};

export const useSize = () => useStoredState(STORED_SIZE);

export const getRootFontSize = () =>
	Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

export function measureArea(panel: HTMLElement): Size {
	const { width, height } = (panel.offsetParent ?? document.body).getBoundingClientRect();
	const rootFontSize = getRootFontSize();
	return {
		width: width / rootFontSize - AREA_MARGIN,
		height: height / rootFontSize - AREA_MARGIN,
	};
}

function resizeLength(savedLength: number, change: number, min: number, max: number) {
	const visibleLength = clamp(savedLength, min, max);
	const nextLength = clamp(visibleLength + change, min, max);
	return nextLength === visibleLength ? savedLength : nextLength;
}

export const resizeSize = (savedSize: Size, change: Size, area: Size): Size => ({
	width: resizeLength(savedSize.width, change.width, MIN_SIZE.width, area.width),
	height: resizeLength(savedSize.height, change.height, MIN_SIZE.height, area.height),
});

const buildLength = (length: number, min: number) =>
	`min(max(${length}rem, ${min}rem), 100% - ${AREA_MARGIN}rem)`;

export const buildSizeStyle = ({ width, height }: Size) =>
	({
		"--panel-width": buildLength(width, MIN_SIZE.width),
		"--panel-height": buildLength(height, MIN_SIZE.height),
	}) as CSSProperties;
