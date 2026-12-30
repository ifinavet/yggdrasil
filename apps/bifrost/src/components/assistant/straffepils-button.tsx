"use client";

import { LiquidMetal, PulsingBorder } from "@paper-design/shaders-react";
import confetti from "canvas-confetti";
import { type CSSProperties, useId, useState } from "react";
import styles from "./straffepils-button.module.css";
import { useHold } from "./use-hold";

const BOOM_MS = 1600;
const SHAKE = [0, -9, 8, -6, 4, -2, 0];
const SMOKE_COLORS = ["pink", "violet", "indigo", "blue"] as const;
const SPARK_COLORS = ["red", ...SMOKE_COLORS, "shine"] as const;

const getColor = (name: (typeof SPARK_COLORS)[number] | "metal") =>
	getComputedStyle(document.documentElement).getPropertyValue(`--straffepils-${name}`).trim();

const isMotionReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function explode(button: HTMLElement) {
	if (isMotionReduced()) return;
	const { left, top, width, height } = button.getBoundingClientRect();
	const x = left + width / 2;
	const y = top + height / 2;
	const boom = document.createElement("div");
	boom.className = styles.boom ?? "";
	boom.style.setProperty("--x", `${x}px`);
	boom.style.setProperty("--y", `${y}px`);
	boom.append(...["b", "i", "i", "i"].map((tag) => document.createElement(tag)));
	document.body.append(boom);
	setTimeout(() => boom.remove(), BOOM_MS);

	const sparks: confetti.Options = {
		origin: { x: x / innerWidth, y: y / innerHeight },
		colors: SPARK_COLORS.map(getColor),
		shapes: ["circle"],
		spread: 360,
		gravity: 0.5,
		decay: 0.92,
	};
	confetti({ ...sparks, particleCount: 170, startVelocity: 62, scalar: 0.45, ticks: 130 });
	confetti({ ...sparks, particleCount: 60, startVelocity: 34, scalar: 0.9, ticks: 90 });
	button.closest("section")?.animate(
		SHAKE.map((shift) => ({
			transform: `translate(${shift}px, ${-shift / 2}px) rotate(${shift / 14}deg)`,
		})),
		{ duration: 460, easing: "ease-out" },
	);
}

export function StraffepilsButton({
	isDisabled,
	onGive,
}: Readonly<{ isDisabled: boolean; onGive: () => void }>) {
	const { progress, surface, holdHandlers } = useHold((button) => {
		explode(button);
		onGive();
	});
	const hintId = useId();
	const [{ smokeColors, metal, shine }] = useState(() => ({
		smokeColors: SMOKE_COLORS.map(getColor),
		metal: getColor("metal"),
		shine: getColor("shine"),
	}));
	const motion = isMotionReduced() ? 0 : 1;

	return (
		<div
			ref={surface}
			className={styles.hold}
			style={{ "--p": progress } as CSSProperties}
			{...(!isDisabled && holdHandlers)}
		>
			<div className={styles.smoke}>
				<PulsingBorder
					className={styles.shader}
					colorBack="#00000000"
					colors={smokeColors}
					scale={1}
					marginLeft={0.12}
					marginRight={0.12}
					marginTop={0.31}
					marginBottom={0.31}
					roundness={1}
					thickness={0.03 + progress * 0.045}
					softness={0.8}
					intensity={0.22 + progress * 0.06}
					bloom={0.3 + progress * 0.08}
					spots={4}
					spotSize={0.55 + progress * 0.25}
					pulse={0.15}
					smoke={0.4 + progress * 0.6}
					smokeSize={0.55 + progress * 0.45}
					speed={motion * 1.1}
				/>
			</div>
			<div className={styles.rim}>
				<LiquidMetal
					className={styles.shader}
					shape="none"
					scale={1}
					colorBack={metal}
					colorTint={shine}
					repetition={2.6}
					softness={0.3}
					shiftRed={0.55}
					shiftBlue={-0.6}
					distortion={0.12 + progress * 0.3}
					contour={0.3}
					angle={70}
					speed={motion * (0.7 + progress * 2.5)}
				/>
				<button
					type="button"
					className={styles.face}
					disabled={isDisabled}
					aria-describedby={hintId}
					onClick={({ detail }) => detail === 0 && onGive()}
				>
					Gi straffepils
				</button>
			</div>
			<span id={hintId} hidden>
				Hold inne for å gi
			</span>
		</div>
	);
}
