"use client";

import { BorderBeam } from "border-beam";
import { createOrb, type OrbActivity } from "@workspace/ui/lib/orb";
import { useTheme } from "next-themes";
import { type ReactNode, useEffect, useState } from "react";
import { resolvePreset, ThinkingOrb } from "thinking-orbs";

const ORB_SPEED = 1 / resolvePreset("searching", 32).speed;

export function Orb({
	activity = "listening",
	size = 32,
	isOnDark,
}: Readonly<{ activity?: OrbActivity; size?: 32 | 64; isOnDark?: boolean }>) {
	const [orb] = useState(() => createOrb(activity));
	useEffect(() => orb.show(activity), [orb, activity]);
	return (
		<ThinkingOrb
			size={size}
			speed={ORB_SPEED}
			theme={isOnDark ? "dark" : "auto"}
			frame={orb.renderFrame}
			aria-hidden
			className="shrink-0"
		/>
	);
}

export function Thinking({
	activity,
	children,
}: Readonly<{ activity: OrbActivity; children: ReactNode }>) {
	return (
		<p className="flex items-center gap-2.5 text-muted-foreground text-sm">
			<Orb activity={activity} />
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
