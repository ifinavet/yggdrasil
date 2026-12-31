"use client";

import {
	createContext,
	type FocusEvent,
	type MouseEvent,
	type ReactNode,
	useCallback,
	useContext,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";

type Anchor = { x: number; above: number; below: number };
type ActiveTip = { content: ReactNode; anchor: Anchor };

type TipApi = {
	show: (content: ReactNode, anchor: Anchor) => void;
	hide: () => void;
};

const TipContext = createContext<TipApi | null>(null);

const EDGE = 8;
const GAP = 12;

export function TipProvider({ children }: Readonly<{ children: ReactNode }>) {
	const [activeTip, setActiveTip] = useState<ActiveTip | null>(null);
	const tipElement = useRef<HTMLDivElement>(null);
	const [tipPosition, setTipPosition] = useState({ left: 0, top: 0, flipped: false });
	const tipApi = useMemo<TipApi>(
		() => ({
			show: (content, anchor) => setActiveTip({ content, anchor }),
			hide: () => setActiveTip(null),
		}),
		[],
	);

	useLayoutEffect(() => {
		if (!activeTip || !tipElement.current) return;
		const { offsetWidth: width, offsetHeight: height } = tipElement.current;
		const flipped = activeTip.anchor.above - height < EDGE;
		setTipPosition({
			left: Math.max(
				EDGE,
				Math.min(window.innerWidth - width - EDGE, activeTip.anchor.x - width / 2),
			),
			top: flipped ? activeTip.anchor.below : activeTip.anchor.above,
			flipped,
		});
	}, [activeTip]);

	return (
		<TipContext.Provider value={tipApi}>
			{children}
			{activeTip && (
				<div
					ref={tipElement}
					role="tooltip"
					className="pointer-events-none fixed z-60 max-w-65 rounded-md bg-foreground px-2.5 py-2 text-caption leading-snug text-background tabular-nums"
					style={{
						left: tipPosition.left,
						top: tipPosition.top,
						transform: tipPosition.flipped ? "none" : "translateY(-100%)",
					}}
				>
					{activeTip.content}
				</div>
			)}
		</TipContext.Provider>
	);
}

function calculateTipAnchor(element: Element, pointer?: { x: number; y: number }): Anchor {
	const box = element.getBoundingClientRect();
	const x = pointer?.x ?? box.left + box.width / 2;
	const y = pointer?.y ?? box.top;
	return { x, above: y - GAP, below: (pointer?.y ?? box.bottom) + GAP + 4 };
}

export function useTip() {
	const tipApi = useContext(TipContext);
	const apiRef = useRef(tipApi);
	apiRef.current = tipApi;
	return useCallback(
		(content: ReactNode) => ({
			tabIndex: 0,
			onMouseMove: (event: MouseEvent<Element>) =>
				apiRef.current?.show(
					content,
					calculateTipAnchor(event.currentTarget, { x: event.clientX, y: event.clientY }),
				),
			onMouseLeave: () => apiRef.current?.hide(),
			onFocus: (event: FocusEvent<Element>) =>
				apiRef.current?.show(content, calculateTipAnchor(event.currentTarget)),
			onBlur: () => apiRef.current?.hide(),
		}),
		[],
	);
}

export function TipSwatch({ color }: Readonly<{ color: string }>) {
	return (
		<span
			className="mr-1.5 inline-block size-2 rounded-[2px]"
			style={{ background: color }}
			aria-hidden
		/>
	);
}

export function TipMuted({ children }: Readonly<{ children: ReactNode }>) {
	return <span className="opacity-75">{children}</span>;
}
