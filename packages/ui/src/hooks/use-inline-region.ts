"use client";

import { useEscape } from "@workspace/ui/hooks/use-escape";
import { useEffect, useRef } from "react";

const FIELD_SELECTOR =
	"input:not([type=hidden], [aria-hidden=true]), textarea, [role=combobox], [contenteditable=true]";
const ACTION_SELECTOR = "button:not(:disabled), a[href]";
const FLOATING_BUTTON_CLEARANCE = "6rem";

export function useInlineRegion<Region extends HTMLElement>(onClose: () => void) {
	const region = useRef<Region>(null);
	const opener = useRef<Element | null>(null);
	useEscape(region, onClose);

	useEffect(() => {
		opener.current ??= document.activeElement;
		const openerRow = opener.current?.parentElement;
		const element = region.current;
		const focusRegion = () => element?.focus({ preventScroll: true });
		if (element) {
			element.tabIndex = -1;
			element.style.outline = "none";
			element.style.scrollMarginBlockEnd = FLOATING_BUTTON_CLEARANCE;
			element.scrollIntoView({ block: "nearest" });
			element.addEventListener("submit", focusRegion);
		}
		const field = element?.querySelector<HTMLElement>(FIELD_SELECTOR);
		if (field) field.focus({ preventScroll: true });
		else focusRegion();
		return () => {
			element?.removeEventListener("submit", focusRegion);
			if (document.activeElement !== document.body) return;
			const nextFocus = opener.current?.isConnected
				? opener.current
				: openerRow?.querySelector(ACTION_SELECTOR);
			if (nextFocus instanceof HTMLElement) nextFocus.focus();
		};
	}, []);

	return region;
}
