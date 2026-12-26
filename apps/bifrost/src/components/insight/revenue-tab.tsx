"use client";

import type { api } from "@workspace/backend/convex/api";
import { JOB_TYPES } from "@workspace/shared/constants";
import {
	insightSemester,
	sameDateLastYear,
	sameSemester,
	semesterCode,
	semesterName,
} from "@workspace/shared/insight";
import { formatCount, formatNokFromOre } from "@workspace/shared/products";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	INSIGHT_NEUTRAL_COLOR,
	PRIMARY_SERIES_COLOR,
	PRODUCT_COLORS,
} from "@/components/common/chart-colors";
import { type Breakdown, Breakdowns, RowShell, Rows, Track } from "./bars";
import { declineBreakdown } from "./decline-reasons";
import { formatShare, niceCeiling } from "./format";
import { scopeCode, trendColumns, useInsight } from "./insight-context";
import { InsightTable, type Legend } from "./insight-panel";
import { useSeasonFilter } from "./season-filter";
import { TipMuted, useTip } from "./tooltip";
import { TrendPanel } from "./trend-chart";

type RevenueData = FunctionReturnType<typeof api.engagement.insight.revenue>;
type SaleRow = RevenueData["rows"][number];

function sumRevenueOre(rows: readonly SaleRow[]) {
	return rows.reduce((total, row) => total + row.ore, 0);
}

function sumSalesByProduct(rows: readonly SaleRow[]) {
	const products = new Map<string, { ore: number; quantity: number }>();
	for (const row of rows) {
		const current = products.get(row.product) ?? { ore: 0, quantity: 0 };
		products.set(row.product, {
			ore: current.ore + row.ore,
			quantity: current.quantity + row.quantity,
		});
	}
	return products;
}

function averagePrice(rows: readonly SaleRow[]) {
	const paid = rows.filter((row) => row.kind === "event" && row.ore > 0);
	if (paid.length === 0) return null;
	return { value: sumRevenueOre(paid) / paid.length / 100, count: paid.length };
}

function countListings(rows: readonly SaleRow[]) {
	return rows
		.filter((row) => row.kind === "listing")
		.reduce((total, row) => total + row.quantity, 0);
}

function listingTypes(rows: readonly SaleRow[]) {
	const known: readonly string[] = JOB_TYPES;
	const rank = (type: string) => (known.includes(type) ? known.indexOf(type) : known.length);
	return [...new Set(rows.flatMap((row) => row.listingType ?? []))].sort(
		(a, b) => rank(a) - rank(b) || a.localeCompare(b, "nb"),
	);
}

function productChanges(currentRows: readonly SaleRow[], previousRows: readonly SaleRow[]) {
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

function formatSignedNok(ore: number) {
	const amount = formatNokFromOre(Math.abs(ore));
	if (ore > 0) return `+${amount}`;
	if (ore < 0) return `−${amount}`;
	return amount;
}

function Budget({ budget }: Readonly<{ budget: RevenueData["budget"] }>) {
	const tip = useTip();
	const high = budget.offerHighOre - budget.offerLowOre;
	const total = budget.confirmedOre + budget.offerHighOre;
	const scale = (ore: number) => `${(ore / Math.max(1, total)) * 100}%`;
	const range = (low: number, upper: number) =>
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
				{high > 0 && (
					<i
						className="block rounded-r-[3px] outline-none"
						style={{
							width: scale(high),
							background: `repeating-linear-gradient(45deg, ${INSIGHT_LIGHT_COLOR} 0 2px, var(--card) 2px 6px)`,
						}}
						{...tip(
							<div>
								<b className="font-semibold">Opptil {formatNokFromOre(high)} til</b>
								<div>Tilbud med ulik pris konkurrerer om {budget.competingDates.join(", ")}</div>
							</div>,
						)}
					/>
				)}
			</div>
			<div className="mt-2 flex justify-between gap-3 tabular-nums">
				<span>{formatNokFromOre(budget.confirmedOre)}</span>
				<span>+{range(budget.offerLowOre, budget.offerHighOre)}</span>
				<b className="ml-auto font-semibold">
					{range(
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

function rowsSoldBy(rows: readonly SaleRow[], code: string, until: number) {
	return rows.filter((row) => row.code === code && row.soldAt <= until);
}

function revenueTrend(
	rows: readonly SaleRow[],
	columns: ReturnType<typeof trendColumns>,
	lastYear: { ore: number; code: string } | null,
	budgets: readonly RevenueData["budget"][],
) {
	const perCode = new Map<string, number>();
	const perProduct = new Map<string, number>();
	for (const row of rows) {
		perCode.set(row.code, (perCode.get(row.code) ?? 0) + row.ore);
		const key = `${row.code}|${row.product}`;
		perProduct.set(key, (perProduct.get(key) ?? 0) + row.ore);
	}
	const productNames = [...new Set(rows.map((row) => row.product))].sort((a, b) =>
		a.localeCompare(b, "nb"),
	);
	const totals = columns.map((column) => (perCode.get(column.code) ?? 0) / 100);
	const budgetOf = new Map(budgets.map((budget) => [semesterCode(budget.target), budget]));
	const aheadValues = (ore: (budget: RevenueData["budget"]) => number) =>
		columns.map((column) => {
			const budget = budgetOf.get(column.code);
			return budget && ore(budget) > 0 ? ore(budget) / 100 : null;
		});
	const booked = aheadValues((budget) => budget.bookedOre);
	const offered = aheadValues((budget) => budget.offerLowOre);
	const ceiling = Math.max(
		1,
		...totals.map((total, index) => total + (booked[index] ?? 0) + (offered[index] ?? 0)),
	);
	const trend = {
		columns,
		ahead: [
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
		bases: columns.map((column) => {
			const waiting = budgetOf.get(column.code)?.waiting ?? 0;
			if (waiting === 0) return null;
			return `${waiting} ${waiting === 1 ? "søknad" : "søknader"} uten tilbud`;
		}),
		series: productNames.map((name, index) => ({
			key: name,
			name,
			color: PRODUCT_COLORS[index % PRODUCT_COLORS.length] as string,
			values: columns.map((column) => (perProduct.get(`${column.code}|${name}`) ?? 0) / 100),
		})),
		topLabels: totals.map((total) => (total === 0 ? null : formatCount(total))),
		lastYear: lastYear && { value: lastYear.ore / 100, name: lastYear.code },
	};
	return { trend, ceiling };
}

function productChangeBreakdown(
	changeRows: ReturnType<typeof productChanges>,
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
				head={[{ label: "Produkt" }, { label: "Endring", right: true }, { label: "Solgt" }]}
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

function shareBreakdown(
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
			<Rows>
				{rows.map((row) => (
					<RowShell
						key={row.label}
						label={row.label}
						value={row.value}
						tip={
							<div>
								<b className="font-semibold">{row.label}</b>
								<TipMuted>
									{formatShare(row.amount / total)} av totalen, {row.quantity} solgt
								</TipMuted>
							</div>
						}
					>
						<Track width={row.amount / total} height={14} />
					</RowShell>
				))}
			</Rows>
		),
		table: (
			<InsightTable
				head={[
					{ label: head },
					{ label: "Solgt", right: true },
					{ label: "Andel", right: true },
					...(valueHead ? [{ label: valueHead, right: true }] : []),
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
	openName: string,
): Breakdown | null {
	const invoicedTotal = invoiced.sentOre + invoiced.pendingOre;
	if (invoiced.sent + invoiced.pending === 0) return null;
	return {
		key: "fakturert",
		title: `${openName}, fakturert og ikke fakturert`,
		legend: [
			{ name: "Fakturert", color: PRIMARY_SERIES_COLOR },
			{ name: "Ikke fakturert", color: INSIGHT_ACCENT_COLOR },
		],
		body: <Invoiced invoiced={invoiced} />,
		table: (
			<InsightTable
				head={[
					{ label: "Status" },
					{ label: "Fakturaer", right: true },
					{ label: "Beløp", right: true },
				]}
				rows={[
					["Fakturert", invoiced.sent, formatNokFromOre(invoiced.sentOre)],
					["Ikke fakturert", invoiced.pending, formatNokFromOre(invoiced.pendingOre)],
					["Sammen", invoiced.sent + invoiced.pending, formatNokFromOre(invoicedTotal)],
				]}
			/>
		),
		controls: (
			<Link className="text-primary hover:underline" href="/invoicing">
				Vis i Fakturaer
			</Link>
		),
	};
}

function buildBudgetBreakdown(budget: RevenueData["budget"]): Breakdown | null {
	if (budget.confirmedOre + budget.offerHighOre === 0) return null;
	return {
		key: "budsjett",
		title: `${semesterName(budget.target)} så langt`,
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
				head={[{ label: "Grunnlag" }, { label: "Verdi", right: true }]}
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
	const { now, semesters, scope, season, open, running, params } = useInsight();
	const seasonFilter = useSeasonFilter();
	const columns = trendColumns(semesters, running);
	const { target } = data.budget;
	const nextColumn = {
		code: semesterCode(target),
		name: semesterName(target),
		season: target.semester,
		open: false,
	};
	const hasNext = data.budget.applications > 0 || data.budget.confirmedEvents > 0;
	const lastYearCutoff = sameDateLastYear(now);
	const lastYearSemester = insightSemester(lastYearCutoff);
	const lastYearRows = lastYearSemester
		? rowsSoldBy(data.rows, semesterCode(lastYearSemester), lastYearCutoff)
		: [];
	const { trend, ceiling } = revenueTrend(
		data.rows,
		hasNext ? [...columns, nextColumn] : columns,
		lastYearSemester
			? { ore: sumRevenueOre(lastYearRows), code: semesterCode(lastYearSemester) }
			: null,
		[data.openBudget, data.budget],
	);
	const rowsIn = (code: string) => data.rows.filter((row) => row.code === code);
	const averages = columns.map((column) => averagePrice(rowsIn(column.code)));
	const lastYearAverage = averagePrice(lastYearRows);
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
		bases: averages.map((entry) => (entry ? `${entry.count} arrangementer` : null)),
		lastYear: lastYearAverage ? { value: lastYearAverage.value, name: "Snittpris" } : null,
	};
	const listings = columns.map((column) => countListings(rowsIn(column.code)));
	const lastYearListings = countListings(lastYearRows);
	const listingTrend = {
		columns,
		series: listingTypes(data.rows).map((type, index) => ({
			key: type,
			name: type,
			color: PRODUCT_COLORS[index % PRODUCT_COLORS.length] as string,
			values: columns.map((column) =>
				countListings(rowsIn(column.code).filter((row) => row.listingType === type)),
			),
		})),
		topLabels: listings.map((count) => (count === 0 ? null : formatCount(count))),
		lastYear: lastYearSemester ? { value: lastYearListings, name: "Stillingsannonser" } : null,
	};

	const compared = scope === "all" ? open : scope;
	const comparedIsOpen = running && sameSemester(compared, open);
	const previous = { semester: compared.semester, year: compared.year - 1 };
	const currentRows = rowsSoldBy(
		data.rows,
		semesterCode(compared),
		comparedIsOpen ? now : Number.POSITIVE_INFINITY,
	);
	const previousRows = rowsSoldBy(
		data.rows,
		semesterCode(previous),
		comparedIsOpen ? lastYearCutoff : Number.POSITIVE_INFINITY,
	);
	const changeRows = productChanges(currentRows, previousRows);
	const change = productChangeBreakdown(
		changeRows,
		comparedIsOpen
			? "Endring fra i fjor til samme dato"
			: `Endring fra ${semesterName(previous).toLowerCase()}`,
		sumRevenueOre(currentRows) - sumRevenueOre(previousRows),
	);

	const scopedRows = scope === "all" ? data.rows : rowsIn(semesterCode(scope));
	const byProduct = shareBreakdown(
		[...sumSalesByProduct(scopedRows)].map(([label, { ore, quantity }]) => ({
			label,
			amount: ore,
			value: formatNokFromOre(ore),
			quantity,
		})),
		{ key: "produkt", title: "Inntekt per produkt", head: "Produkt", valueHead: "Inntekt" },
	);
	const byListingType = shareBreakdown(
		listingTypes(scopedRows).map((label) => {
			const quantity = countListings(scopedRows.filter((row) => row.listingType === label));
			return { label, amount: quantity, value: formatCount(quantity), quantity };
		}),
		{ key: "stillingstype", title: "Solgte stillingsannonser etter type", head: "Type" },
	);

	const invoicedBreakdown = buildInvoicedBreakdown(data.invoiced, semesterName(open));
	const budgetBreakdown = buildBudgetBreakdown(data.budget);

	return (
		<>
			<TrendPanel
				title="Inntekt eks. mva. per semester"
				kind="bar"
				stacked
				data={trend}
				max={niceCeiling(Math.max(ceiling, trend.lastYear?.value ?? 0) * 1.15, 50_000)}
				format={(value) => `${formatCount(value)} kr`}
				tickFormat={(value) => (value === 0 ? "0" : `${formatCount(value / 1000)} 000`)}
				selectedCode={scopeCode(scope)}
				season={season}
				height={220}
				lastYearLabel="Samme dato i fjor"
				controls={
					<>
						{seasonFilter.controls}
						<Link className="text-primary hover:underline" href="/invoicing">
							Vis i Fakturaer
						</Link>
					</>
				}
				alwaysShowControls={seasonFilter.alwaysShowControls}
			/>
			<div className="grid gap-4 max-md:gap-3 md:grid-cols-2">
				<TrendPanel
					title="Snittpris per arrangement"
					data={averageTrend}
					max={niceCeiling(
						Math.max(
							1,
							...averages.map((entry) => entry?.value ?? 0),
							lastYearAverage?.value ?? 0,
						) * 1.15,
						10_000,
					)}
					format={(value) => `${formatCount(value)} kr`}
					tickFormat={(value) => (value === 0 ? "0" : `${formatCount(value / 1000)} 000`)}
					selectedCode={scopeCode(scope)}
					season={season}
					half
					lastYearLabel="Samme dato i fjor"
				/>
				<TrendPanel
					title="Stillingsannonser solgt per semester"
					kind="bar"
					stacked
					data={listingTrend}
					max={niceCeiling(Math.max(1, ...listings, lastYearListings) * 1.2, 4)}
					format={formatCount}
					selectedCode={scopeCode(scope)}
					season={season}
					half
					lastYearLabel="Samme dato i fjor"
				/>
			</div>
			<Breakdowns
				items={[
					byProduct,
					byListingType,
					change,
					budgetBreakdown,
					invoicedBreakdown,
					declineBreakdown(data.declines, scope),
				]}
				by={params.get("by")}
				onBy={(by) => params.update({ by })}
			/>
		</>
	);
}
