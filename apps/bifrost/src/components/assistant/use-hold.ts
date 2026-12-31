import { hapticDrag } from "ios-haptics";
import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from "react";

const HOLD_MS = 1600;
const RELEASE_MS = 350;
const TICKS = 16;
const FINAL_VIBRATION = [90, 25, 60, 25, 260];

const countTicks = (level: number) => Math.floor(level ** 2 * TICKS);
const isHoldKey = ({ key }: KeyboardEvent) => key === " " || key === "Enter";

export function useHold(onConfirm: (holdTarget: HTMLElement) => void) {
	const holdTarget = useRef<HTMLDivElement>(null);
	const haptics = useRef<ReturnType<typeof hapticDrag>>(null);
	const confirm = useRef(onConfirm);
	const level = useRef(0);
	const [progress, setProgress] = useState(0);
	const [isHeld, setIsHeld] = useState(false);

	useEffect(() => {
		confirm.current = onConfirm;
	}, [onConfirm]);

	useEffect(() => {
		const drag = hapticDrag(holdTarget.current);
		haptics.current = drag;
		return () => drag.destroy();
	}, []);

	useEffect(() => {
		let previousTime: number | undefined;
		let frame = requestAnimationFrame(function charge(time) {
			const step = (time - (previousTime ?? time)) / (isHeld ? HOLD_MS : -RELEASE_MS);
			const nextLevel = Math.min(1, Math.max(0, level.current + step));
			const isFull = nextLevel === 1;
			if (isHeld && countTicks(nextLevel) > countTicks(level.current)) {
				haptics.current?.trigger();
				navigator.vibrate?.(6 + 30 * nextLevel);
			}
			previousTime = time;
			level.current = isFull ? 0 : nextLevel;
			setProgress(level.current);
			if (isFull) {
				navigator.vibrate?.(FINAL_VIBRATION);
				setIsHeld(false);
				if (holdTarget.current) confirm.current(holdTarget.current);
			} else if (isHeld || nextLevel > 0) frame = requestAnimationFrame(charge);
		});
		return () => cancelAnimationFrame(frame);
	}, [isHeld]);

	const release = () => setIsHeld(false);

	return {
		progress,
		surface: holdTarget,
		holdHandlers: {
			onPointerDown: ({ button }: MouseEvent) => setIsHeld(button === 0),
			onPointerUp: release,
			onPointerLeave: release,
			onPointerCancel: release,
			onBlur: release,
			onContextMenu: (event: MouseEvent) => event.preventDefault(),
			onKeyDown: (event: KeyboardEvent) => {
				if (!isHoldKey(event)) return;
				event.preventDefault();
				setIsHeld(true);
			},
			onKeyUp: (event: KeyboardEvent) => {
				if (isHoldKey(event)) event.preventDefault();
				release();
			},
		},
	};
}
