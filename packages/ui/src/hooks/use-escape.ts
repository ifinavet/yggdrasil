"use client";

import { type RefObject, useEffect } from "react";

export function useEscape(region: RefObject<HTMLElement | null>, onEscape: () => void) {
	useEffect(() => {
		const handleEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || !region.current?.contains(event.target as Node)) return;
			event.preventDefault();
			onEscape();
		};
		window.addEventListener("keydown", handleEscape, true);
		return () => window.removeEventListener("keydown", handleEscape, true);
	}, [region, onEscape]);
}
