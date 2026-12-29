import { type PointerEvent, type RefObject, useRef, useState } from "react";
import type { Corner } from "./corner";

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
	corner: Corner,
	onMove: (corner: Corner) => void,
) {
	const start = useRef<Start>(null);
	const [drag, setDrag] = useState<Drag>();

	function stop() {
		start.current = null;
		setDrag(undefined);
	}

	const handlers = {
		onPointerDown(event: PointerEvent<HTMLElement>) {
			const target = event.target as Element;
			const area = panel.current?.offsetParent;
			const isHandle = event.currentTarget.contains(target) && !target.closest("button, a");
			if (event.button !== 0 || !isHandle || !panel.current || !area) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			start.current = {
				x: event.clientX,
				y: event.clientY,
				panel: panel.current.getBoundingClientRect(),
				area: area.getBoundingClientRect(),
			};
			setDrag({ x: 0, y: 0, target: corner });
		},
		onPointerMove(event: PointerEvent<HTMLElement>) {
			if (!start.current) return;
			const { panel: from } = start.current;
			const x = clamp(event.clientX - start.current.x, -from.left, window.innerWidth - from.right);
			const y = clamp(event.clientY - start.current.y, -from.top, window.innerHeight - from.bottom);
			setDrag({ x, y, target: nearestCorner(start.current, x, y) });
		},
		onPointerUp() {
			if (drag) onMove(drag.target);
			stop();
		},
		onPointerCancel: stop,
	};

	return { drag, handlers };
}
