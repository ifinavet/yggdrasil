"use client";

import type { api } from "@workspace/backend/convex/api";
import { JOB_TYPES } from "@workspace/shared/constants";
import {
	formatInsightSemester,
	formatShare,
	getInsightSemester,
	getSameDateLastYear,
	isSameSemester,
	sumSalesByProduct,
} from "@workspace/shared/insight";
import { convertKronerToOre, formatCount, formatNokFromOre } from "@workspace/shared/products";
import { formatSemesterCode } from "@workspace/shared/time";
import { pluralize } from "@workspace/shared/utils";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import {
	buildProductColors,
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	INSIGHT_NEUTRAL_COLOR,
	PRIMARY_SERIES_COLOR,
	PRODUCT_COLORS,
} from "@/components/common/chart-colors";
import { FINANCE_ROUTES } from "@/components/finance/finance-routes";
import { ArchiveNote } from "./archive-note";
import { BarList, type Breakdown, Breakdowns, RowShell, Rows } from "./bars";
import { buildDeclineBreakdown } from "./decline-reasons";
import { calculateCeiling } from "./format";
import { buildTrendColumns, getScopeCode, useInsight } from "./insight-context";
import { InsightTable, type Legend } from "./insight-panel";
import { useSeasonFilter } from "./season-filter";
import { TipMuted, useTip } from "./tooltip";
import { TrendPanel } from "./trend-chart";

type RevenueData = FunctionReturnType<typeof api.engagement.insight.revenue>;
type SaleRow = RevenueData["rows"][number];

const ARCHIVED_PRICES_TEXT = "Fra arkivet, for det meste listepriser";

function sumRevenueOre(rows: readonly SaleRow[]) {
	return rows.reduce((total, row) => total + row.ore, 0);
}

function calculateAveragePrice(rows: readonly SaleRow[]) {
	const paid = rows.filter((row) => row.kind === "event" && row.ore > 0);
	if (paid.length === 0) return null;
	return { value: sumRevenueOre(paid) / paid.length / 100, count: paid.length };
}

type ListingRow = Pick<SaleRow, "code" | "listingType" | "quantity">;

function countListings(rows: readonly ListingRow[]) {
	return rows.reduce((total, row) => total + row.quantity, 0);
}

function collectListingTypes(rows: readonly ListingRow[]) {
	const knownTypes: readonly string[] = JOB_TYPES;
	const getTypeRank = (type: string) =>
		knownTypes.includes(type) ? knownTypes.indexOf(type) : knownTypes.length;
	return [...new Set(rows.flatMap((row) => row.listingType ?? []))].sort(
		(a, b) => getTypeRank(a) - getTypeRank(b) || a.localeCompare(b, "nb"),
	);
}

function calculateProductChanges(
	currentRows: readonly SaleRow[],
	previousRows: readonly SaleRow[],
) {
	const current = sumSalesByProduct(currentRows);
	const previous = sumSalesByProduct(previousRows);
	return [...new Set([...current.keys(), ...previous.keys()])]
		.map((product) => ({
			product,
			change: (current.get(product)?.ore ?? 0) - (previous.get(product)?.ore ?? 0),
			current: current.get(product)?.quantity ?? 0,
			earlier: previous.get(product)?.quantity ?? 0,
		}))
		.filter((row) => row.change !== 0 || row.current !== row.earlier)
		.sort((a, b) => b.change - a.change);
}

function formatKroner(kroner: number) {
	return formatNokFromOre(convertKronerToOre(kroner));
}

function formatSignedNok(ore: number) {
	const amount = formatNokFromOre(Math.abs(ore));
	if (ore > 0) return `+${amount}`;
	if (ore < 0) return `−${amount}`;
	return amount;
}

function Budget({ budget }: Readonly<{ budget: RevenueData["budget"] }>) {
	const tip = useTip();
	const offerRangeOre = budget.offerHighOre - budget.offerLowOre;
	const total = budget.confirmedOre + budget.offerHighOre;
	const scale = (ore: number) => `${(ore / Math.max(1, total)) * 100}%`;
	const formatPriceRange = (low: number, upper: number) =>
		low === upper
			? formatNokFromOre(low)
			: `${formatNokFromOre(low)} til ${formatNokFromOre(upper)}`;
	return (
		<div className="px-4 pt-3.5 pb-4.5">
			<div className="flex h-5.5 gap-0.5">
				<i
					className="block rounded-l-[3px] outline-none"
					style={{ width: scale(budget.confirmedOre), background: PRIMARY_SERIES_COLOR }}
					{...tip(
						<div>
							<b className="font-semibold">Bekreftet: {formatNokFromOre(budget.confirmedOre)}</b>
							<div>
								{budget.confirmedEvents} arrangementer og {budget.confirmedListings}{" "}
								stillingsannonser
							</div>
						</div>,
					)}
				/>
				<i
					className="block outline-none"
					style={{ width: scale(budget.offerLowOre), background: INSIGHT_LIGHT_COLOR }}
					{...tip(
						<div>
							<b className="font-semibold">
								Tilbud uten svar: minst {formatNokFromOre(budget.offerLowOre)}
							</b>
							<div>
								{budget.offers} tilbud på datoer som fortsatt er ledige, til dagens listepris
							</div>
						</div>,
					)}
				/>
				{offerRangeOre > 0 && (
					<i
						className="block rounded-r-[3px] outline-none"
						style={{
							width: scale(offerRangeOre),
							background: `repeating-linear-gradient(45deg, ${INSIGHT_LIGHT_COLOR} 0 2px, var(--card) 2px 6px)`,
						}}
						{...tip(
							<div>
								<b className="font-semibold">Opptil {formatNokFromOre(offerRangeOre)} til</b>
								<div>Tilbud med ulik pris konkurrerer om {budget.competingDates.join(", ")}</div>
							</div>,
						)}
					/>
				)}
			</div>
			<div className="mt-2 flex justify-between gap-3 tabular-nums">
				<span>{formatNokFromOre(budget.confirmedOre)}</span>
				<span>+{formatPriceRange(budget.offerLowOre, budget.offerHighOre)}</span>
				<b className="ml-auto font-semibold">
					{formatPriceRange(
						budget.confirmedOre + budget.offerLowOre,
						budget.confirmedOre + budget.offerHighOre,
					)}
				</b>
			</div>
		</div>
	);
}

function Invoiced({ invoiced }: Readonly<{ invoiced: RevenueData["invoiced"] }>) {
	const tip = useTip();
	const total = Math.max(1, invoiced.sentOre + invoiced.pendingOre);
	const scale = (ore: number) => `${(ore / total) * 100}%`;
	return (
		<div className="px-4 pt-3.5 pb-4.5">
			<div className="flex h-5.5 gap-0.5">
				<i
					className="block rounded-l-[3px] outline-none"
					style={{ width: scale(invoiced.sentOre), background: PRIMARY_SERIES_COLOR }}
					{...tip(
						<div>
							<b className="font-semibold">Fakturert: {formatNokFromOre(invoiced.sentOre)}</b>
							<div>{invoiced.sent} fakturaer</div>
						</div>,
					)}
				/>
				<i
					className="block rounded-r-[3px] outline-none"
					style={{ width: scale(invoiced.pendingOre), background: INSIGHT_ACCENT_COLOR }}
					{...tip(
						<div>
							<b className="font-semibold">
								Ikke fakturert: {formatNokFromOre(invoiced.pendingOre)}
							</b>
							<div>{invoiced.pending} fakturaer</div>
						</div>,
					)}
				/>
			</div>
			<div className="mt-2 flex justify-between gap-3 tabular-nums">
				<span>{formatNokFromOre(invoiced.sentOre)}</span>
				<span>{formatNokFromOre(invoiced.pendingOre)}</span>
			</div>
		</div>
	);
}

function selectSoldRows(rows: readonly SaleRow[], code: string, until: number) {
	return rows.filter((row) => row.code === code && row.soldAt <= until);
}

export function buildRevenueTrend(
	rows: readonly SaleRow[],
	columns: ReturnType<typeof buildTrendColumns>,
	lastYear: { ore: number; code: string } | null,
	budgets: readonly RevenueData["budget"][],
	productNames: readonly string[],
) {
	const oreByCode = new Map<string, number>();
	const oreByProduct = new Map<string, number>();
	for (const row of rows) {
		oreByCode.set(row.code, (oreByCode.get(row.code) ?? 0) + row.ore);
		const key = `${row.code}|${row.product}`;
		oreByProduct.set(key, (oreByProduct.get(key) ?? 0) + row.ore);
	}
	const productColors = buildProductColors(
		productNames,
		rows.map((row) => row.product),
	);
	const soldNames = new Set(rows.map((row) => row.product));
	const archivedCodes = new Set(rows.filter((row) => row.isArchived).map((row) => row.code));
	const totals = columns.map((column) => (oreByCode.get(column.code) ?? 0) / 100);
	const budgetBySemester = new Map(
		budgets.map((budget) => [formatSemesterCode(budget.target), budget]),
	);
	const listForecastValues = (ore: (budget: RevenueData["budget"]) => number) =>
		columns.map((column) => {
			const budget = budgetBySemester.get(column.code);
			return budget && ore(budget) > 0 ? ore(budget) / 100 : null;
		});
	const booked = listForecastValues((budget) => budget.bookedOre);
	const offered = listForecastValues((budget) => budget.offerLowOre);
	const ceiling = Math.max(
		1,
		...totals.map((total, index) => total + (booked[index] ?? 0) + (offered[index] ?? 0)),
	);
	const trend = {
		columns,
		forecast: [
			{
				key: "booked",
				name: "Bekreftet, ikke holdt ennå",
				color: INSIGHT_NEUTRAL_COLOR,
				values: booked,
			},
			{
				key: "offered",
				name: "Tilbud uten svar",
				color: INSIGHT_NEUTRAL_COLOR,
				outlined: true,
				values: offered,
			},
		],
		basisLabels: columns.map((column) => {
			if (archivedCodes.has(column.code)) return ARCHIVED_PRICES_TEXT;
			const waiting = budgetBySemester.get(column.code)?.waiting ?? 0;
			if (waiting === 0) return null;
			return `${pluralize(waiting, "søknad", "søknader")} uten tilbud`;
		}),
		series: [...productColors]
			.filter(([name]) => soldNames.has(name))
			.map(([name, color]) => ({
				key: name,
				name,
				color,
				values: columns.map((column) => (oreByProduct.get(`${column.code}|${name}`) ?? 0) / 100),
			})),
		topLabels: totals.map((total) => (total === 0 ? null : formatKroner(total))),
		compactTopLabels: {
			unit: "tusen kr",
			labels: totals.map((total) => (total === 0 ? null : formatCount(Math.round(total / 1000)))),
		},
		lastYear: lastYear && { value: lastYear.ore / 100, name: lastYear.code },
	};
	return { trend, ceiling };
}

function buildProductChangeBreakdown(
	changeRows: ReturnType<typeof calculateProductChanges>,
	title: string,
	totalChange: number,
): Breakdown | null {
	const largest = Math.max(1, ...changeRows.map((row) => Math.abs(row.change)));

	if (changeRows.length === 0) return null;
	return {
		key: "endring",
		title,
		body: (
			<Rows>
				{changeRows.map((row) => (
					<RowShell
						key={row.product}
						label={row.product}
						value={formatSignedNok(row.change)}
						tip={
							<div>
								<b className="font-semibold">{row.product}</b>
								<TipMuted>
									{row.current} mot {row.earlier} solgt
								</TipMuted>
							</div>
						}
					>
						<div className="relative h-3.5">
							<div className="absolute -top-1 -bottom-1 left-1/2 border-l border-muted-foreground" />
							<i
								className={`absolute inset-y-0 ${row.change >= 0 ? "left-1/2 rounded-r-[3px]" : "right-1/2 rounded-l-[3px]"}`}
								style={{
									width: `${(Math.abs(row.change) / largest) * 50}%`,
									background: row.change >= 0 ? PRIMARY_SERIES_COLOR : INSIGHT_ACCENT_COLOR,
								}}
							/>
						</div>
					</RowShell>
				))}
			</Rows>
		),
		table: (
			<InsightTable
				headings={[
					{ label: "Produkt" },
					{ label: "Endring", isRightAligned: true },
					{ label: "Solgt" },
				]}
				rows={[
					...changeRows.map((row) => [
						row.product,
						formatSignedNok(row.change),
						`${row.current} mot ${row.earlier}`,
					]),
					[
						"Sum",
						formatSignedNok(totalChange),
						`${changeRows.reduce((total, row) => total + row.current, 0)} mot ${changeRows.reduce((total, row) => total + row.earlier, 0)}`,
					],
				]}
			/>
		),
	};
}

function buildRevenueBreakdown(
	entries: readonly { label: string; amount: number; value: string; quantity: number }[],
	{ key, title, head, valueHead }: { key: string; title: string; head: string; valueHead?: string },
): Breakdown | null {
	const total = entries.reduce((sum, entry) => sum + entry.amount, 0);
	if (total === 0) return null;
	const rows = [...entries].sort((a, b) => b.amount - a.amount);
	return {
		key,
		title,
		body: (
			<BarList
				height={14}
				rows={rows.map((row) => ({
					label: row.label,
					value: row.value,
					width: row.amount / total,
					detail: (
						<TipMuted>
							{formatShare(row.amount / total)} av totalen, {row.quantity} solgt
						</TipMuted>
					),
				}))}
			/>
		),
		table: (
			<InsightTable
				headings={[
					{ label: head },
					{ label: "Solgt", isRightAligned: true },
					{ label: "Andel", isRightAligned: true },
					...(valueHead ? [{ label: valueHead, isRightAligned: true }] : []),
				]}
				rows={rows.map((row) => [
					row.label,
					row.quantity,
					formatShare(row.amount / total),
					...(valueHead ? [row.value] : []),
				])}
			/>
		),
	};
}

function buildInvoicedBreakdown(
	invoiced: RevenueData["invoiced"],
	openSemesterName: string,
): Breakdown | null {
	const invoicedTotal = invoiced.sentOre + invoiced.pendingOre;
	if (invoiced.sent + invoiced.pending === 0) return null;
	return {
		key: "fakturert",
		title: `${openSemesterName}, fakturert og ikke fakturert`,
		legend: [
			{ name: "Fakturert", color: PRIMARY_SERIES_COLOR },
			{ name: "Ikke fakturert", color: INSIGHT_ACCENT_COLOR },
		],
		body: <Invoiced invoiced={invoiced} />,
		table: (
			<InsightTable
				headings={[
					{ label: "Status" },
					{ label: "Fakturaer", isRightAligned: true },
					{ label: "Beløp", isRightAligned: true },
				]}
				rows={[
					["Fakturert", invoiced.sent, formatNokFromOre(invoiced.sentOre)],
					["Ikke fakturert", invoiced.pending, formatNokFromOre(invoiced.pendingOre)],
					["Sammen", invoiced.sent + invoiced.pending, formatNokFromOre(invoicedTotal)],
				]}
			/>
		),
		controls: (
			<Link className="text-primary hover:underline" href={FINANCE_ROUTES.sentInvoices}>
				Vis i Økonomi
			</Link>
		),
	};
}

function buildBudgetBreakdown(budget: RevenueData["budget"]): Breakdown | null {
	if (budget.confirmedOre + budget.offerHighOre === 0) return null;
	return {
		key: "budsjett",
		title: `${formatInsightSemester(budget.target)} så langt`,
		body: <Budget budget={budget} />,
		legend: [
			{ name: "Bekreftet", color: PRIMARY_SERIES_COLOR },
			{ name: "Tilbud uten svar", color: INSIGHT_LIGHT_COLOR },
			...(budget.offerHighOre > budget.offerLowOre
				? [
						{
							name: "Konkurrerende tilbud",
							color: INSIGHT_LIGHT_COLOR,
							mark: "hatch",
						} satisfies Legend,
					]
				: []),
		],
		controls: (
			<Link className="text-primary hover:underline" href="/semesterplan">
				Vis i Semesterplan
			</Link>
		),
		table: (
			<InsightTable
				headings={[{ label: "Grunnlag" }, { label: "Verdi", isRightAligned: true }]}
				rows={[
					["Bekreftet", formatNokFromOre(budget.confirmedOre)],
					[
						"Tilbud uten svar på ledige datoer",
						budget.offerLowOre === budget.offerHighOre
							? formatNokFromOre(budget.offerLowOre)
							: `${formatNokFromOre(budget.offerLowOre)} til ${formatNokFromOre(budget.offerHighOre)}`,
					],
					[
						"Samlet",
						`${formatNokFromOre(budget.confirmedOre + budget.offerLowOre)} til ${formatNokFromOre(budget.confirmedOre + budget.offerHighOre)}`,
					],
				]}
			/>
		),
	};
}

export function RevenueTab({ data }: Readonly<{ data: RevenueData }>) {
	const { now, semesters, scope, season, open, isRunning, params } = useInsight();
	const seasonFilter = useSeasonFilter();
	const columns = buildTrendColumns(semesters, isRunning);
	const { target } = data.budget;
	const targetColumn = {
		code: formatSemesterCode(target),
		name: formatInsightSemester(target),
		season: target.semester,
		open: false,
	};
	const hasTargetBudget = data.budget.applications > 0 || data.budget.confirmedEvents > 0;
	const lastYearCutoff = getSameDateLastYear(now);
	const lastYearSemester = getInsightSemester(lastYearCutoff);
	const lastYearRows = lastYearSemester
		? selectSoldRows(data.rows, formatSemesterCode(lastYearSemester), lastYearCutoff)
		: [];
	const { trend, ceiling } = buildRevenueTrend(
		data.rows,
		hasTargetBudget ? [...columns, targetColumn] : columns,
		lastYearSemester
			? { ore: sumRevenueOre(lastYearRows), code: formatSemesterCode(lastYearSemester) }
			: null,
		[data.openBudget, data.budget],
		data.productNames,
	);
	const selectSemesterRows = (code: string) => data.rows.filter((row) => row.code === code);
	const averages = columns.map((column) => calculateAveragePrice(selectSemesterRows(column.code)));
	const lastYearAverage = calculateAveragePrice(lastYearRows);
	const averageTrend = {
		columns,
		series: [
			{
				key: "average",
				name: "Snittpris",
				color: PRIMARY_SERIES_COLOR,
				values: averages.map((entry) => entry?.value ?? null),
			},
		],
		basisLabels: averages.map((entry) => (entry ? `${entry.count} arrangementer` : null)),
		lastYear: lastYearAverage ? { value: lastYearAverage.value, name: "Snittpris" } : null,
	};
	const listingRows: ListingRow[] = [
		...data.rows.filter((row) => row.kind === "listing"),
		...data.archivedListings,
	];
	const selectSemesterListings = (code: string) => listingRows.filter((row) => row.code === code);
	const listings = columns.map((column) => countListings(selectSemesterListings(column.code)));
	const lastYearListings = countListings(lastYearRows.filter((row) => row.kind === "listing"));
	const listingTrend = {
		columns,
		series: collectListingTypes(listingRows).map((type, index) => ({
			key: type,
			name: type,
			color: PRODUCT_COLORS[index % PRODUCT_COLORS.length] as string,
			values: columns.map((column) =>
				countListings(
					selectSemesterListings(column.code).filter((row) => row.listingType === type),
				),
			),
		})),
		topLabels: listings.map((count) => (count === 0 ? null : formatCount(count))),
		lastYear: lastYearSemester ? { value: lastYearListings, name: "Stillingsannonser" } : null,
	};

	const comparedSemester = scope === "all" ? open : scope;
	const isComparedSemesterOpen = isRunning && isSameSemester(comparedSemester, open);
	const previous = { semester: comparedSemester.semester, year: comparedSemester.year - 1 };
	const currentRows = selectSoldRows(
		data.rows,
		formatSemesterCode(comparedSemester),
		isComparedSemesterOpen ? now : Number.POSITIVE_INFINITY,
	);
	const previousRows = selectSoldRows(
		data.rows,
		formatSemesterCode(previous),
		isComparedSemesterOpen ? lastYearCutoff : Number.POSITIVE_INFINITY,
	);
	const changeRows = calculateProductChanges(currentRows, previousRows);
	const change = buildProductChangeBreakdown(
		changeRows,
		isComparedSemesterOpen
			? "Endring fra i fjor til samme dato"
			: `Endring fra ${formatInsightSemester(previous).toLowerCase()}`,
		sumRevenueOre(currentRows) - sumRevenueOre(previousRows),
	);

	const scopedRows = scope === "all" ? data.rows : selectSemesterRows(formatSemesterCode(scope));
	const scopedListings =
		scope === "all" ? listingRows : selectSemesterListings(formatSemesterCode(scope));
	const productBreakdown = buildRevenueBreakdown(
		[...sumSalesByProduct(scopedRows)].map(([label, { ore, quantity }]) => ({
			label,
			amount: ore,
			value: formatNokFromOre(ore),
			quantity,
		})),
		{ key: "produkt", title: "Inntekt per produkt", head: "Produkt", valueHead: "Inntekt" },
	);
	const listingTypeBreakdown = buildRevenueBreakdown(
		collectListingTypes(scopedListings).map((label) => {
			const quantity = countListings(scopedListings.filter((row) => row.listingType === label));
			return { label, amount: quantity, value: formatCount(quantity), quantity };
		}),
		{ key: "stillingstype", title: "Solgte stillingsannonser etter type", head: "Type" },
	);

	const invoicedBreakdown = buildInvoicedBreakdown(data.invoiced, formatInsightSemester(open));
	const budgetBreakdown = buildBudgetBreakdown(data.budget);

	return (
		<>
			<ArchiveNote
				hasListings={data.archivedListings.length > 0}
				hasPrices={data.rows.some((row) => row.isArchived)}
			/>
			<TrendPanel
				title="Inntekt eks. mva. per semester"
				kind="bar"
				isStacked
				data={trend}
				max={calculateCeiling(Math.max(ceiling, trend.lastYear?.value ?? 0) * 1.15, 50_000)}
				format={formatKroner}
				selectedCode={getScopeCode(scope)}
				season={season}
				height={220}
				lastYearLabel="Samme dato i fjor"
				controls={
					<>
						{seasonFilter.controls}
						<Link className="text-primary hover:underline" href={FINANCE_ROUTES.sentInvoices}>
							Vis i Økonomi
						</Link>
					</>
				}
				alwaysShowControls={seasonFilter.alwaysShowControls}
			/>
			<div className="grid gap-4 max-md:gap-3 md:grid-cols-2">
				<TrendPanel
					title="Snittpris per arrangement"
					data={averageTrend}
					max={calculateCeiling(
						Math.max(
							1,
							...averages.map((entry) => entry?.value ?? 0),
							lastYearAverage?.value ?? 0,
						) * 1.15,
						10_000,
					)}
					format={formatKroner}
					selectedCode={getScopeCode(scope)}
					season={season}
					isHalfWidth
					lastYearLabel="Samme dato i fjor"
				/>
				<TrendPanel
					title="Stillingsannonser solgt per semester"
					kind="bar"
					isStacked
					data={listingTrend}
					max={calculateCeiling(Math.max(1, ...listings, lastYearListings) * 1.2, 4)}
					format={formatCount}
					selectedCode={getScopeCode(scope)}
					season={season}
					isHalfWidth
					lastYearLabel="Samme dato i fjor"
				/>
			</div>
			<Breakdowns
				items={[
					productBreakdown,
					listingTypeBreakdown,
					change,
					budgetBreakdown,
					invoicedBreakdown,
					buildDeclineBreakdown(data.declines, scope),
				]}
				by={params.get("by")}
				onSelectionChange={(by) => params.update({ by })}
			/>
		</>
	);
}
