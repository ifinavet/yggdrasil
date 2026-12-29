"use client";

import { BorderBeam } from "border-beam";
import { cn } from "@workspace/ui/lib/utils";
import { createOrb, type OrbActivity } from "@workspace/ui/lib/orb";
import Image from "next/image";
import { useTheme } from "next-themes";
import { type ReactNode, useEffect, useState } from "react";
import { resolvePreset, ThinkingOrb } from "thinking-orbs";
import gradient from "../assets/orb.webp";

const ORB_SPEED = 1 / resolvePreset("searching", 32).speed;

export function Orb({
	activity = "listening",
	size = 32,
	className,
	children,
}: Readonly<{
	activity?: OrbActivity;
	size?: 32 | 64;
	className?: string;
	children?: ReactNode;
}>) {
	const [orb] = useState(() => createOrb(activity));
	useEffect(() => orb.show(activity), [orb, activity]);
	return (
		<span
			aria-hidden
			className={cn(
				"relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-black text-white",
				className,
			)}
		>
			<Image
				src={gradient}
				alt=""
				fill
				sizes="6rem"
				className={cn(
					"scale-150 motion-safe:animate-[spin_14s_linear_infinite]",
					children && "[animation-play-state:paused]",
				)}
			/>
			<span className="relative">
				{children ?? <ThinkingOrb size={size} speed={ORB_SPEED} theme="dark" frame={orb.frame} />}
			</span>
		</span>
	);
}

export function Thinking({
	activity,
	children,
}: Readonly<{ activity: OrbActivity; children: ReactNode }>) {
	return (
		<p className="flex items-center gap-2.5 text-muted-foreground text-sm">
			<Orb activity={activity} className="size-10" />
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
