"use client";

import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { UndoLabel } from "@workspace/ui/components/undo-label";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const TOAST_POSITION = "bottom-right";
const TICK_MS = 200;

function countRemainingSeconds(expiresAt: number) {
	return Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
}

export function Countdown({
	expiresAt,
	onExpire,
}: Readonly<{ expiresAt: number; onExpire: () => void }>) {
	const [secondsLeft, setSecondsLeft] = useState(() => countRemainingSeconds(expiresAt));

	useEffect(() => {
		const tick = () => setSecondsLeft(countRemainingSeconds(expiresAt));
		tick();
		const timer = setInterval(tick, TICK_MS);
		return () => clearInterval(timer);
	}, [expiresAt]);

	useEffect(() => {
		if (secondsLeft === 0) onExpire();
	}, [secondsLeft, onExpire]);

	return (
		<span aria-hidden className="relative grid size-8 shrink-0 place-items-center">
			<svg aria-hidden viewBox="0 0 32 32" className="-rotate-90 absolute inset-0 fill-none stroke-2">
				<circle cx="16" cy="16" r="14" className="stroke-border" />
				<circle
					cx="16"
					cy="16"
					r="14"
					pathLength={1}
					strokeDasharray={1}
					strokeDashoffset={1 - (secondsLeft * 1000) / UNDO_WINDOW_MS}
					className="stroke-current transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none"
				/>
			</svg>
			<span className="font-medium text-xs tabular-nums">{secondsLeft}</span>
		</span>
	);
}

function UndoToast({
	message,
	defaultExpiresAt,
	serverExpiresAt,
	onUndo,
	onExpire,
}: Readonly<{
	message: string;
	defaultExpiresAt: number;
	serverExpiresAt?: Promise<number>;
	onUndo: () => Promise<void>;
	onExpire: () => void;
}>) {
	const [expiresAt, setExpiresAt] = useState(defaultExpiresAt);
	const [isUndoing, setIsUndoing] = useState(false);

	useEffect(() => {
		void serverExpiresAt?.then((expiry) => setExpiresAt((current) => Math.min(current, expiry)));
	}, [serverExpiresAt]);

	return (
		<div className="flex w-full items-center gap-3 rounded-md border bg-popover p-3 text-popover-foreground text-sm shadow-lg min-[601px]:w-[356px]">
			<Countdown
				expiresAt={expiresAt}
				onExpire={() => {
					if (!isUndoing) onExpire();
				}}
			/>
			<p role="status" className="min-w-0 flex-1 break-words">
				{message}
			</p>
			<Button
				type="button"
				variant="outline"
				className="shrink-0"
				disabled={isUndoing}
				onClick={() => {
					setIsUndoing(true);
					void onUndo();
				}}
			>
				<UndoLabel />
			</Button>
		</div>
	);
}

export function showUndoToast({
	id,
	message,
	defaultExpiresAt,
	serverExpiresAt,
	undo,
}: Readonly<{
	id?: string;
	message: string;
	defaultExpiresAt: number;
	serverExpiresAt?: Promise<number>;
	undo: () => Promise<unknown>;
}>) {
	toast.custom(
		(toastId) => (
			<UndoToast
				key={defaultExpiresAt}
				message={message}
				defaultExpiresAt={defaultExpiresAt}
				serverExpiresAt={serverExpiresAt}
				onExpire={() => toast.dismiss(toastId)}
				onUndo={async () => {
					try {
						await undo();
						toast.success("Gjenopprettet", { position: TOAST_POSITION });
					} catch (error) {
						toast.error(getConvexErrorMessage(error, "Kunne ikke angre. Prøv igjen."), {
							position: TOAST_POSITION,
						});
					}
					toast.dismiss(toastId);
				}}
			/>
		),
		{ id, position: TOAST_POSITION, duration: Number.POSITIVE_INFINITY },
	);
}
