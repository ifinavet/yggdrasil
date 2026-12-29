import { type MouseEvent, type PointerEvent, type RefObject, useRef, useState } from "react";
import type { Corner } from "./corner";

const CLICK_DISTANCE = 5;

type Drag = { x: number; y: number; target: Corner };
type Start = { x: number; y: number; panel: DOMRect; area: DOMRect };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function nearestCorner({ panel, area }: Start, x: number, y: number): Corner {
	const isLeft = panel.x + panel.width / 2 + x < area.x + area.width / 2;
	const isTop = panel.y + panel.height / 2 + y < area.y + area.height / 2;
	return `${isTop ? "top" : "bottom"}-${isLeft ? "left" : "right"}`;
}

export function useDragToCorner(
	panel: RefObject<HTMLElement | null>,
	onMove: (corner: Corner) => void,
) {
	const start = useRef<Start>(null);
	const wasDragged = useRef(false);
	const [drag, setDrag] = useState<Drag>();

	function stop() {
		start.current = null;
		setDrag(undefined);
	}

	const handlers = {
		onPointerDown(event: PointerEvent<HTMLElement>) {
			wasDragged.current = false;
			const control = (event.target as Element).closest("button, a");
			const area = panel.current?.offsetParent;
			const isHandle =
				event.currentTarget.contains(event.target as Element) &&
				(!control || control === event.currentTarget);
			if (event.button !== 0 || !isHandle || !panel.current || !area) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			start.current = {
				x: event.clientX,
				y: event.clientY,
				panel: panel.current.getBoundingClientRect(),
				area: area.getBoundingClientRect(),
			};
		},
		onPointerMove(event: PointerEvent<HTMLElement>) {
			if (!start.current) return;
			const { panel: from } = start.current;
			const movedX = event.clientX - start.current.x;
			const movedY = event.clientY - start.current.y;
			if (!wasDragged.current && Math.hypot(movedX, movedY) < CLICK_DISTANCE) return;
			wasDragged.current = true;
			const x = clamp(movedX, -from.left, window.innerWidth - from.right);
			const y = clamp(movedY, -from.top, window.innerHeight - from.bottom);
			setDrag({ x, y, target: nearestCorner(start.current, x, y) });
		},
		onPointerUp() {
			if (drag) onMove(drag.target);
			stop();
		},
		onPointerCancel() {
			wasDragged.current = false;
			stop();
		},
		onClickCapture(event: MouseEvent) {
			if (wasDragged.current) event.stopPropagation();
			wasDragged.current = false;
		},
	};

	return { drag, handlers };
}
