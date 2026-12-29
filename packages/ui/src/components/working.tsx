"use client";

import { BorderBeam } from "border-beam";
import { useTheme } from "next-themes";
import type { ComponentProps, ReactNode } from "react";
import { ThinkingOrb } from "thinking-orbs";

export function Thinking({
	state,
	children,
}: Readonly<{ state: ComponentProps<typeof ThinkingOrb>["state"]; children: ReactNode }>) {
	return (
		<p className="flex items-center gap-2.5 text-muted-foreground text-sm">
			<ThinkingOrb state={state} size={32} aria-hidden className="shrink-0" />
			<span className="shimmer-text wrap-anywhere min-w-0">{children}</span>
		</p>
	);
}

export function WorkingBorder({
	active,
	children,
}: Readonly<{ active: boolean; children: ReactNode }>) {
	const { resolvedTheme } = useTheme();
	return (
		<BorderBeam active={active} theme={active && resolvedTheme === "dark" ? "dark" : "light"}>
			{children}
		</BorderBeam>
	);
}
