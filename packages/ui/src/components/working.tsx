"use client";

import { BorderBeam } from "border-beam";
import { useTheme } from "next-themes";
import type { ReactNode } from "react";
import { ThinkingOrb } from "thinking-orbs";

export function ThinkingIcon({ onDark }: Readonly<{ onDark?: boolean }>) {
	return (
		<ThinkingOrb
			state="breathing"
			size={32}
			theme={onDark ? "dark" : "auto"}
			color={onDark ? "#ffffff" : undefined}
			dotSize={onDark ? 1.6 : 1}
			aria-hidden
			className="shrink-0"
		/>
	);
}

export function Thinking({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<p className="flex items-center gap-2.5 text-muted-foreground text-sm">
			<ThinkingIcon />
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
