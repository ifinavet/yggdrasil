import { type PointerEvent, type RefObject, useRef, useState } from "react";
import type { Corner } from "./corner";
import { getRootFontSize, measureArea, resizeSize, type Size } from "./size";

export type Edge = "width" | "height" | "corner";
type ResizeStart = { x: number; y: number; area: Size };

export function useResize(
	panel: RefObject<HTMLElement | null>,
	corner: Corner,
	savedSize: Size,
	onResize: (size: Size) => void,
) {
	const start = useRef<ResizeStart>(null);
	const [draft, setDraft] = useState<Size>();
	const directionX = corner.endsWith("left") ? 1 : -1;
	const directionY = corner.startsWith("top") ? 1 : -1;

	function endResize() {
		start.current = null;
		setDraft(undefined);
	}

	function measureDraggedSize(edge: Edge, { clientX, clientY }: PointerEvent) {
		if (!start.current) return;
		const { x, y, area } = start.current;
		const rootFontSize = getRootFontSize();
		const change = {
			width: edge === "height" ? 0 : ((clientX - x) * directionX) / rootFontSize,
			height: edge === "width" ? 0 : ((clientY - y) * directionY) / rootFontSize,
		};
		return resizeSize(savedSize, change, area);
	}

	const buildHandlers = (edge: Edge) => ({
		onPointerDown(event: PointerEvent<HTMLElement>) {
			if (event.button !== 0 || !panel.current) return;
			event.preventDefault();
			event.currentTarget.setPointerCapture(event.pointerId);
			start.current = { x: event.clientX, y: event.clientY, area: measureArea(panel.current) };
		},
		onPointerMove(event: PointerEvent<HTMLElement>) {
			const size = measureDraggedSize(edge, event);
			if (size) setDraft(size);
		},
		onPointerUp(event: PointerEvent<HTMLElement>) {
			const size = measureDraggedSize(edge, event);
			if (size && (size.width !== savedSize.width || size.height !== savedSize.height))
				onResize(size);
			endResize();
		},
		onPointerCancel: endResize,
	});

	return { size: draft ?? savedSize, isResizing: draft !== undefined, buildHandlers };
}
