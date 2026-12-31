"use client";

import {
	type CompanyStats,
	formatShare,
	getTenureBucket,
	hasRegisteredListings,
	type OutboundTarget,
	TENURE_LABELS,
} from "@workspace/shared/insight";
import { formatCount, formatNokFromOre } from "@workspace/shared/products";
import { Button } from "@workspace/ui/components/button";
import { Table } from "@workspace/ui/components/table";
import Link from "next/link";
import { useState } from "react";
import { MUTED_SERIES_COLOR, PRIMARY_SERIES_COLOR } from "@/components/common/chart-colors";
import { BarList } from "./bars";
import { calculateCeiling, formatWholePercent } from "./format";
import { InsightPanel, InsightTable } from "./insight-panel";
import { TipMuted, useTip } from "./tooltip";
import { useIsPhone } from "./use-insight-params";

const MAP_LEFT = 76;
const MAP_RIGHT = 28;
const MAP_TOP = 14;
const MAP_BOTTOM = 34;
const REVENUE_LABEL_COUNT = 3;
const DEMAND_LABEL_COUNT = 2;
const REVENUE_STEP_ORE = 10_000_000;
const VISIBLE_COMPANY_COUNT = 8;
const LABEL_GAP_X = 140;
const LABEL_GAP_Y = 16;

function CompanyDot({
	stats,
	cx,
	cy,
	label,
	isAnchoredEnd,
	href,
	onPick,
}: Readonly<{
	stats: CompanyStats;
	cx: number;
	cy: number;
	label: boolean;
	isAnchoredEnd: boolean;
	href: string;
	onPick: (companyId: string) => void;
}>) {
	const tip = useTip();
	return (
		<a
			href={href}
			aria-label={stats.company.name}
			className="cursor-pointer outline-none [&:hover>circle:nth-child(2)]:stroke-[var(--foreground)]"
			onClick={(event) => {
				event.preventDefault();
				onPick(stats.company.companyId);
			}}
			{...tip(
				<div>
					<b className="font-semibold">{stats.company.name}</b>
					<div>{formatNokFromOre(stats.revenueOre)} i inntekt</div>
					<div>{formatShare(stats.demand ?? 0)} etterspørsel</div>
					<TipMuted>
						{appendListingCount(`${formatCount(stats.events)} arrangementer`, stats)}
					</TipMuted>
				</div>,
			)}
		>
			<circle cx={cx} cy={cy} r="12" fill="transparent" />
			<circle
				cx={cx}
				cy={cy}
				r="5"
				fill={PRIMARY_SERIES_COLOR}
				stroke="var(--card)"
				strokeWidth="2"
			/>
			{label && (
				<text
					x={isAnchoredEnd ? cx - 9 : cx + 9}
					y={cy + 4}
					textAnchor={isAnchoredEnd ? "end" : "start"}
					className="fill-foreground text-xs"
				>
					{stats.company.name}
				</text>
			)}
		</a>
	);
}

function getTickAnchor(tick: number, max: number) {
	if (tick === 0) return "start";
	if (tick === max) return "end";
	return "middle";
}

export function CompanyMap({
	stats,
	averageDemand,
	toHref,
	onPick,
}: Readonly<{
	stats: readonly CompanyStats[];
	averageDemand: number | null;
	toHref: (companyId: string) => string;
	onPick: (companyId: string) => void;
}>) {
	const isPhone = useIsPhone();
	const plottedStats = stats.filter(
		(entry) => !entry.company.mainSponsor && entry.events > 0 && entry.demand !== null,
	);
	if (plottedStats.length < 2) return null;
	const width = isPhone ? 360 : 1000;
	const height = isPhone ? 260 : 320;
	const left = isPhone ? 58 : MAP_LEFT;
	const xMax = calculateCeiling(
		Math.max(...plottedStats.map((entry) => entry.revenueOre)) * 1.08,
		REVENUE_STEP_ORE,
	);
	const yMax = calculateCeiling(
		Math.max(100, ...plottedStats.map((entry) => (entry.demand ?? 0) * 100)) * 1.08,
		50,
	);
	const x = (ore: number) => left + (ore / xMax) * (width - left - MAP_RIGHT);
	const y = (share: number) =>
		MAP_TOP + (1 - (share * 100) / yMax) * (height - MAP_TOP - MAP_BOTTOM);
	const averageRevenue =
		plottedStats.reduce((total, entry) => total + entry.revenueOre, 0) / plottedStats.length;
	const candidates = isPhone
		? []
		: [
				...[...plottedStats]
					.sort((a, b) => b.revenueOre - a.revenueOre)
					.slice(0, REVENUE_LABEL_COUNT),
				...[...plottedStats]
					.sort((a, b) => (b.demand ?? 0) - (a.demand ?? 0))
					.slice(0, DEMAND_LABEL_COUNT),
				...[...plottedStats]
					.sort((a, b) => (a.demand ?? 0) - (b.demand ?? 0))
					.slice(0, DEMAND_LABEL_COUNT),
			];
	const labelPoints: { x: number; y: number }[] = [];
	const labeledIds = new Set<string>();
	for (const entry of candidates) {
		const point = { x: x(entry.revenueOre), y: y(entry.demand ?? 0) };
		const isCrowded = labelPoints.some(
			(placedPoint) =>
				Math.abs(placedPoint.y - point.y) < LABEL_GAP_Y &&
				Math.abs(placedPoint.x - point.x) < LABEL_GAP_X,
		);
		if (isCrowded || labeledIds.has(entry.company.companyId)) continue;
		labelPoints.push(point);
		labeledIds.add(entry.company.companyId);
	}
	const xTicks = [0, xMax / 2, xMax];
	const yTicks = [0, yMax / 2, yMax];

	return (
		<InsightPanel
			title="Inntekt og etterspørsel per bedrift"
			legend={[
				{ name: "Bedrift", color: PRIMARY_SERIES_COLOR },
				{ name: "Snitt", color: MUTED_SERIES_COLOR, mark: "dashed" },
			]}
			table={
				<InsightTable
					headings={[
						{ label: "Bedrift" },
						{ label: "Inntekt", isRightAligned: true },
						{ label: "Etterspørsel", isRightAligned: true },
						{ label: "Arrangementer", isRightAligned: true },
					]}
					rows={[...plottedStats]
						.sort((a, b) => b.revenueOre - a.revenueOre)
						.map((entry) => [
							entry.company.name,
							formatNokFromOre(entry.revenueOre),
							formatShare(entry.demand ?? 0),
							entry.events,
						])}
				/>
			}
		>
			<div className="px-3 pt-1 pb-2 max-md:px-1">
				<svg
					viewBox={`0 0 ${width} ${height}`}
					width="100%"
					role="img"
					aria-label="Inntekt og etterspørsel per bedrift"
				>
					<title>Inntekt og etterspørsel per bedrift</title>
					{yTicks.map((tick) => (
						<g key={`y${tick}`}>
							<line
								x1={left}
								x2={width - MAP_RIGHT}
								y1={y(tick / 100)}
								y2={y(tick / 100)}
								stroke="var(--border)"
							/>
							<text
								x={left - 8}
								y={y(tick / 100) + 4}
								textAnchor="end"
								className="fill-muted-foreground text-xs"
							>
								{formatWholePercent(tick)}
							</text>
						</g>
					))}
					{xTicks.map((tick) => (
						<text
							key={`x${tick}`}
							x={x(tick)}
							y={height - MAP_BOTTOM + 18}
							textAnchor={getTickAnchor(tick, xMax)}
							className="fill-muted-foreground text-xs"
						>
							{formatNokFromOre(tick)}
						</text>
					))}
					<text x={left + 4} y={MAP_TOP + 10} className="fill-muted-foreground text-xs">
						Etterspørsel
					</text>
					<text
						x={width - MAP_RIGHT}
						y={height - MAP_BOTTOM - 6}
						textAnchor="end"
						className="fill-muted-foreground text-xs"
					>
						Inntekt
					</text>
					<line
						x1={x(averageRevenue)}
						x2={x(averageRevenue)}
						y1={MAP_TOP}
						y2={height - MAP_BOTTOM}
						stroke={MUTED_SERIES_COLOR}
						strokeDasharray="4 3"
					/>
					{averageDemand !== null && (
						<line
							x1={left}
							x2={width - MAP_RIGHT}
							y1={y(averageDemand)}
							y2={y(averageDemand)}
							stroke={MUTED_SERIES_COLOR}
							strokeDasharray="4 3"
						/>
					)}
					{plottedStats.map((entry) => {
						const cx = x(entry.revenueOre);
						return (
							<CompanyDot
								key={entry.company.companyId}
								stats={entry}
								cx={cx}
								cy={y(entry.demand ?? 0)}
								label={labeledIds.has(entry.company.companyId)}
								isAnchoredEnd={cx > width * 0.75}
								href={toHref(entry.company.companyId)}
								onPick={onPick}
							/>
						);
					})}
				</svg>
			</div>
		</InsightPanel>
	);
}

export function RevenueByCompany({ stats }: Readonly<{ stats: readonly CompanyStats[] }>) {
	const ranked = stats
		.filter((entry) => entry.revenueOre > 0)
		.sort((a, b) => b.revenueOre - a.revenueOre);
	if (ranked.length === 0) return null;
	const total = ranked.reduce((sum, entry) => sum + entry.revenueOre, 0);
	const smallerCompanies = ranked.slice(VISIBLE_COMPANY_COUNT);
	const rows = [
		...ranked.slice(0, VISIBLE_COMPANY_COUNT).map((entry) => ({
			key: entry.company.companyId,
			name: entry.company.name,
			ore: entry.revenueOre,
			detail: appendListingCount(`${formatCount(entry.events)} arrangementer`, entry),
		})),
		...(smallerCompanies.length > 0
			? [
					{
						key: "rest",
						name: `${smallerCompanies.length} andre bedrifter`,
						ore: smallerCompanies.reduce((sum, entry) => sum + entry.revenueOre, 0),
						detail: smallerCompanies.map((entry) => entry.company.name).join(", "),
					},
				]
			: []),
	];
	const maxOre = Math.max(...rows.map((row) => row.ore));
	return (
		<InsightPanel
			title="Inntekt per bedrift"
			table={
				<InsightTable
					headings={[
						{ label: "Bedrift" },
						{ label: "Inntekt", isRightAligned: true },
						{ label: "Andel", isRightAligned: true },
					]}
					rows={ranked.map((entry) => [
						entry.company.name,
						formatNokFromOre(entry.revenueOre),
						formatShare(entry.revenueOre / total),
					])}
				/>
			}
		>
			<BarList
				height={10}
				rows={rows.map((row) => ({
					id: row.key,
					label: row.name,
					value: formatNokFromOre(row.ore),
					width: row.ore / maxOre,
					detail: (
						<>
							<div>
								{formatNokFromOre(row.ore)}, {formatShare(row.ore / total)} av all inntekt
							</div>
							<TipMuted>{row.detail}</TipMuted>
						</>
					),
				}))}
			/>
		</InsightPanel>
	);
}

export function CompanyTenure({ stats }: Readonly<{ stats: readonly CompanyStats[] }>) {
	const hostingStats = stats.filter((entry) => entry.events > 0);
	if (hostingStats.length === 0) return null;
	const buckets = TENURE_LABELS.map((label) => ({ label, names: [] as string[] }));
	for (const entry of hostingStats) {
		buckets[getTenureBucket(entry.semesters)]?.names.push(entry.company.name);
	}
	const maxNameCount = Math.max(1, ...buckets.map((bucket) => bucket.names.length));
	return (
		<InsightPanel
			title="Semestre med arrangement per bedrift"
			table={
				<InsightTable
					headings={[
						{ label: "Semestre" },
						{ label: "Bedrifter", isRightAligned: true },
						{ label: "Andel", isRightAligned: true },
					]}
					rows={buckets.map((bucket) => [
						bucket.label,
						bucket.names.length,
						formatShare(bucket.names.length / hostingStats.length),
					])}
				/>
			}
		>
			<BarList
				height={10}
				rows={buckets.map((bucket) => ({
					label: bucket.label,
					value: formatCount(bucket.names.length),
					width: bucket.names.length / maxNameCount,
					detail: (
						<>
							<div>
								{formatCount(bucket.names.length)} bedrifter,{" "}
								{formatShare(bucket.names.length / hostingStats.length)}
							</div>
							{bucket.names.length > 0 && <TipMuted>{bucket.names.join(", ")}</TipMuted>}
						</>
					),
				}))}
			/>
		</InsightPanel>
	);
}

type ListingCount = Pick<CompanyStats, "companyEvents" | "listings">;

export function isListingCountUnknown({ companyEvents, listings }: ListingCount) {
	return (
		companyEvents.length > 0 && companyEvents.every(({ isArchived }) => isArchived) && !listings
	);
}

export function appendListingCount(text: string, count: ListingCount) {
	return isListingCountUnknown(count) ? text : `${text}, ${formatCount(count.listings)} annonser`;
}

export function isRevenueUnknown(stats: CompanyStats) {
	return (
		stats.companyEvents.every(({ isArchived, product }) => isArchived && !product) &&
		!stats.revenueOre &&
		!hasRegisteredListings(stats)
	);
}

export function Revenue({ stats }: Readonly<{ stats: CompanyStats }>) {
	if (stats.company.mainSponsor && !stats.revenueOre)
		return <span className="text-muted-foreground">Ikke fakturert</span>;
	if (isRevenueUnknown(stats)) return <span className="text-muted-foreground">Ikke målt</span>;
	return formatNokFromOre(stats.revenueOre);
}

const VISIBLE_TARGET_COUNT = 8;

export function OutboundTargets({
	targets,
	targetSemesterName,
}: Readonly<{
	targets: readonly OutboundTarget[];
	targetSemesterName: string;
}>) {
	const [isAllShown, setIsAllShown] = useState(false);
	if (targets.length === 0) return null;
	const visibleTargets = isAllShown ? targets : targets.slice(0, VISIBLE_TARGET_COUNT);
	return (
		<InsightPanel
			title={`Bør kontaktes før ${targetSemesterName}`}
			alwaysShowControls
			controls={
				targets.length > VISIBLE_TARGET_COUNT && (
					<Button
						type="button"
						variant="link"
						size="inline"
						onClick={() => setIsAllShown((value) => !value)}
					>
						{isAllShown ? "Vis færre" : `Vis alle ${targets.length}`}
					</Button>
				)
			}
		>
			<Table className="border-collapse tabular-nums">
				<thead className="text-left text-caption text-muted-foreground max-md:hidden">
					<tr>
						<th className="border-b px-4 py-2 font-normal">Bedrift</th>
						<th className="border-b px-3 py-2 font-normal">Hvorfor</th>
						<th className="border-b px-3 py-2 text-right font-normal">Etterspørsel</th>
						<th className="border-b px-3 py-2 text-right font-normal">Inntekt</th>
					</tr>
				</thead>
				<tbody>
					{visibleTargets.map(({ stats, reasons }) => (
						<tr
							key={stats.company.companyId}
							className="border-b last:border-b-0 hover:bg-muted/60"
						>
							<td className="min-w-36 px-4 py-2 align-top">
								<Link
									className="font-medium text-primary hover:underline"
									href={`/companies/${stats.company.companyId}`}
								>
									{stats.company.name}
								</Link>
								<div className="text-caption text-muted-foreground md:hidden">
									{reasons.join(", ")}
								</div>
							</td>
							<td className="px-3 py-2 align-top max-md:hidden">{reasons.join(", ")}</td>
							<td className="px-3 py-2 text-right align-top whitespace-nowrap max-md:hidden">
								{stats.demand === null ? (
									<span className="text-muted-foreground">Ikke målt</span>
								) : (
									formatShare(stats.demand)
								)}
							</td>
							<td className="px-3 py-2 text-right align-top whitespace-nowrap max-md:hidden">
								<Revenue stats={stats} />
							</td>
						</tr>
					))}
				</tbody>
			</Table>
		</InsightPanel>
	);
}
