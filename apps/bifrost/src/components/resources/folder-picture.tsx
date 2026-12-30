import { cn } from "@workspace/ui/lib/utils";
import { type CSSProperties, memo, useId } from "react";
import { ART_HEIGHT, ART_WIDTH, buildSheets, type FolderArt } from "@/lib/folder-art";

const SHEET_COLORS = [
	["--cloth-strong", "--cloth-warm"],
	["--cloth-navy", "--cloth-light"],
	["--cloth-light", "--cloth-pale"],
	["--cloth-warm", "--cloth-strong"],
] as const;

const COLOR_STOPS = [
	{ offset: 0, color: 0 },
	{ offset: 0.45, color: 1 },
	{ offset: 0.75, color: 0 },
	{ offset: 1, color: 1 },
] as const;

export const FolderPicture = memo(function FolderPicture({
	hue,
	wave,
	seed,
	className,
}: FolderArt & Readonly<{ seed: string; className?: string }>) {
	const id = useId();
	const sheets = buildSheets(wave, seed);

	return (
		<svg
			aria-hidden
			viewBox={`0 0 ${ART_WIDTH} ${ART_HEIGHT}`}
			preserveAspectRatio="xMidYMid slice"
			className={cn("folder-picture", className)}
			style={{ "--hue": hue } as CSSProperties}
		>
			<defs>
				<linearGradient id={`${id}sky`} x2="1" y2="1">
					<stop stopColor="var(--cloth-sky)" />
					<stop offset="1" stopColor="var(--cloth-sky-deep)" />
				</linearGradient>
				{SHEET_COLORS.map((colors, index) => (
					<linearGradient key={colors.join("")} id={`${id}sheet${index}`}>
						{COLOR_STOPS.map(({ offset, color }) => (
							<stop key={offset} offset={offset} stopColor={`var(${colors[color]})`} />
						))}
					</linearGradient>
				))}
			</defs>
			<rect width={ART_WIDTH} height={ART_HEIGHT} fill={`url(#${id}sky)`} />
			{sheets.map(({ layers, threads, edges }, index) => (
				<g key={edges} fill="none">
					<g fill={`url(#${id}sheet${index})`} fillOpacity="0.15">
						{layers.map((layer) => (
							<path key={layer} d={layer} />
						))}
					</g>
					<path d={threads} stroke="var(--cloth-thread)" strokeWidth="0.5" strokeOpacity="0.42" />
					<path d={edges} stroke="var(--cloth-edge)" strokeOpacity="0.9" />
				</g>
			))}
		</svg>
	);
});
