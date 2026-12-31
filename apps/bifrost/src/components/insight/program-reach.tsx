"use client";

import {
	calculateProgramReach,
	calculateRatio,
	formatShare,
	type ProgramReachRow,
	type ReachGroup,
} from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import type { ReactNode } from "react";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	PRIMARY_SERIES_COLOR,
} from "@/components/common/chart-colors";
import { InsightPanel, InsightTable } from "./insight-panel";
import { TipMuted, TipSwatch, useTip } from "./tooltip";

const UNREACHED_COLOR = "var(--border)";

const PARTS = [
	{ key: "attended", name: "Har kommet på noe", color: PRIMARY_SERIES_COLOR },
	{ key: "missed", name: "Meldte seg på, men kom aldri", color: INSIGHT_ACCENT_COLOR },
	{ key: "undecided", name: "Påmeldt, men oppmøtet er ikke klart", color: INSIGHT_LIGHT_COLOR },
] as const;

function ReachRow({ row }: Readonly<{ row: ProgramReachRow }>) {
	const tip = useTip();
	const parts = PARTS.filter(({ key }) => row[key] > 0);
	return (
		<div
			className="grid cursor-default grid-cols-[270px_minmax(0,1fr)_48px_88px] items-center gap-x-3 px-4 py-1.5 outline-none hover:bg-muted focus:bg-muted max-md:grid-cols-[minmax(0,1fr)_auto_auto] max-md:gap-y-1 max-md:px-3"
			{...tip(
				<div>
					<b className="font-semibold">{row.label}</b>
					{parts.map(({ key, name, color }) => (
						<div key={key}>
							<TipSwatch color={color} />
							{name}: {formatCount(row[key])}
						</div>
					))}
					<TipMuted>{formatCount(row.population)} aktive studenter med profil</TipMuted>
				</div>,
			)}
		>
			<div>{row.label}</div>
			<div
				className="flex h-3.5 gap-0.5 overflow-hidden rounded-[3px] max-md:order-last max-md:col-span-3 max-md:h-2.5"
				style={{ background: UNREACHED_COLOR }}
			>
				{parts.map(({ key, color }) => (
					<i
						key={key}
						style={{ width: `${(row[key] / row.population) * 100}%`, background: color }}
					/>
				))}
			</div>
			<div className="text-right font-semibold whitespace-nowrap tabular-nums">
				{formatShare(calculateRatio(row.attended, row.population) ?? 0)}
			</div>
			<div className="text-right whitespace-nowrap tabular-nums">
				{formatCount(row.attended)} av {formatCount(row.population)}
			</div>
		</div>
	);
}

export function ProgramReachPanel({
	reach,
	cohort,
	semester,
	controls,
}: Readonly<{
	reach: readonly ReachGroup[];
	cohort: string | null;
	semester: string;
	controls: ReactNode;
}>) {
	const { programs, small } = calculateProgramReach(reach, cohort);
	const rows = [...programs, ...small];
	if (rows.length === 0) return null;
	const shown = PARTS.filter(({ key }) => key !== "undecided" || rows.some((row) => row[key] > 0));
	return (
		<InsightPanel
			title={`Hvilke studieprogram har vi nådd ${semester}?`}
			controls={controls}
			alwaysShowControls={cohort !== null}
			legend={[
				...shown.map(({ name, color }) => ({ name, color })),
				{ name: "Har ikke meldt seg på noe", color: UNREACHED_COLOR },
			]}
			table={
				<InsightTable
					headings={[
						{ label: "Studieprogram" },
						{ label: "Andel som har kommet", isRightAligned: true },
						...shown.map(({ name }) => ({ label: name, isRightAligned: true })),
						{ label: "Aktive studenter med profil", isRightAligned: true },
					]}
					rows={rows.map((row) => [
						row.label,
						formatShare(calculateRatio(row.attended, row.population) ?? 0),
						...shown.map(({ key }) => formatCount(row[key])),
						formatCount(row.population),
					])}
				/>
			}
		>
			<div className="pb-2.5">
				{programs.map((row) => (
					<ReachRow key={row.label} row={row} />
				))}
				{small.length > 0 && programs.length > 0 && (
					<div className="mx-4 mt-2 border-t pt-3 pb-1 max-md:mx-3">
						Enkeltemner og program med få studenter
					</div>
				)}
				{small.map((row) => (
					<ReachRow key={row.label} row={row} />
				))}
			</div>
		</InsightPanel>
	);
}
