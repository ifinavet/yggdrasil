import { type PointerEvent, type RefObject, useRef, useState } from "react";
import type { Corner } from "./corner";
import { getRootFontSize, measureArea, resizeSize, type Size } from "./size";

export type Edge = "width" | "height" | "corner";
type Start = { x: number; y: number; area: Size };

export function useResize(
	panel: RefObject<HTMLElement | null>,
	corner: Corner,
	savedSize: Size,
	onResize: (size: Size) => void,
) {
	const start = useRef<Start>(null);
	const [draft, setDraft] = useState<Size>();
	const directionX = corner.endsWith("left") ? 1 : -1;
	const directionY = corner.startsWith("top") ? 1 : -1;

	function endResize() {
		start.current = null;
		setDraft(undefined);
	}

	const buildHandlers = (edge: Edge) => ({
		onPointerDown(event: PointerEvent<HTMLElement>) {
			if (event.button !== 0 || !panel.current) return;
			event.preventDefault();
			event.currentTarget.setPointerCapture(event.pointerId);
			start.current = { x: event.clientX, y: event.clientY, area: measureArea(panel.current) };
		},
		onPointerMove(event: PointerEvent<HTMLElement>) {
			if (!start.current) return;
			const { x, y, area } = start.current;
			const rootFontSize = getRootFontSize();
			const change = {
				width: edge === "height" ? 0 : ((event.clientX - x) * directionX) / rootFontSize,
				height: edge === "width" ? 0 : ((event.clientY - y) * directionY) / rootFontSize,
			};
			setDraft(resizeSize(savedSize, change, area));
		},
		onPointerUp() {
			if (draft && (draft.width !== savedSize.width || draft.height !== savedSize.height))
				onResize(draft);
			endResize();
		},
		onPointerCancel: endResize,
	});

	return { size: draft ?? savedSize, isResizing: draft !== undefined, buildHandlers };
}
