"use client";

import type { api } from "@workspace/backend/convex/api";
import {
	calculateTopCompanyShare,
	countReturnsByFirstProduct,
	formatShare,
} from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import { HOUR_MS } from "@workspace/shared/time";
import { pluralize } from "@workspace/shared/utils";
import type { FunctionReturnType } from "convex/server";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	INSIGHT_NEUTRAL_COLOR,
	PRIMARY_SERIES_COLOR,
} from "@/components/common/chart-colors";
import { BarList } from "./bars";
import { calculateCeiling, formatHours, formatWholePercent } from "./format";
import { getScopeCode, useInsight } from "./insight-context";
import { InsightPanel, InsightTable } from "./insight-panel";
import { type TrendColumn, TrendPanel } from "./trend-chart";

type CompaniesData = FunctionReturnType<typeof api.engagement.insight.companies>;
type Offers = CompaniesData["plan"][number]["offers"];

function formatPayingLabel(paying: number) {
	if (paying === 0) return null;
	return `${pluralize(paying, "bedrift", "bedrifter")} betalte`;
}

function countOffers({ accepted, newDate, declined, pending }: Offers) {
	return accepted + newDate + declined + pending;
}

export function CompanyOffers({
	plan,
	columns,
}: Readonly<{ plan: CompaniesData["plan"]; columns: readonly TrendColumn[] }>) {
	const { scope, season } = useInsight();
	const offersByCode = new Map(plan.map(({ code, offers }) => [code, offers]));
	const offers = columns.map((column) => {
		const semesterOffers = offersByCode.get(column.code);
		return semesterOffers && countOffers(semesterOffers) > 0 ? semesterOffers : null;
	});
	if (offers.every((entry) => entry === null)) return null;
	const answers = [
		{ key: "accepted", name: "Takket ja", color: PRIMARY_SERIES_COLOR },
		{ key: "newDate", name: "Ba om en annen dato", color: INSIGHT_LIGHT_COLOR },
		{ key: "declined", name: "Takket nei", color: INSIGHT_ACCENT_COLOR },
		{ key: "pending", name: "Ikke svart", color: INSIGHT_NEUTRAL_COLOR },
	] as const;
	const waits = offers.map((entry) =>
		entry?.medianAnswerMs == null ? null : entry.medianAnswerMs / HOUR_MS,
	);
	const shared = { selectedCode: getScopeCode(scope), season, isHalfWidth: true } as const;
	return (
		<div className="grid gap-4 max-md:gap-3 md:grid-cols-2">
			<TrendPanel
				title="Hva svarer bedriftene på tilbud?"
				kind="bar"
				isStacked
				data={{
					columns,
					series: answers.map(({ key, name, color }) => ({
						key,
						name,
						color,
						values: offers.map((entry) => entry?.[key] ?? null),
					})),
					basisLabels: offers.map((entry) =>
						entry
							? `${formatShare(entry.accepted / countOffers(entry))} av ${countOffers(entry)} tilbud ga ja`
							: null,
					),
				}}
				max={calculateCeiling(
					Math.max(...offers.map((entry) => (entry ? countOffers(entry) : 0))) * 1.2,
					4,
				)}
				format={formatCount}
				{...shared}
			/>
			<TrendPanel
				title="Hvor lenge venter vi på svar fra bedriftene?"
				kind="bar"
				data={{
					columns,
					series: [
						{
							key: "wait",
							name: "Halvparten svarte innen",
							color: PRIMARY_SERIES_COLOR,
							values: waits,
						},
					],
					basisLabels: offers.map((entry) =>
						entry ? `${countOffers(entry) - entry.pending} svar` : null,
					),
				}}
				max={calculateCeiling(Math.max(1, ...waits.map((hours) => hours ?? 0)) * 1.15, 48)}
				format={formatHours}
				tickFormat={(hours) => `${formatCount(hours / 24)} d`}
				{...shared}
			/>
		</div>
	);
}

export function TopCompanies({
	companies,
	columns,
}: Readonly<{ companies: CompaniesData["companies"]; columns: readonly TrendColumn[] }>) {
	const { scope, season } = useInsight();
	const shares = columns.map(({ code }) => calculateTopCompanyShare(companies, code));
	if (shares.every(({ share }) => share === null)) return null;
	return (
		<TrendPanel
			title="Hvor mye av inntekten kommer fra de fem største bedriftene?"
			data={{
				columns,
				series: [
					{
						key: "top",
						name: "De fem største",
						color: PRIMARY_SERIES_COLOR,
						values: shares.map(({ share }) => (share === null ? null : share * 100)),
					},
				],
				basisLabels: shares.map(({ paying }) => formatPayingLabel(paying)),
			}}
			min={0}
			max={100}
			format={formatWholePercent}
			selectedCode={getScopeCode(scope)}
			season={season}
			isHalfWidth
		/>
	);
}

export function FirstProductReturns({
	companies,
}: Readonly<{ companies: CompaniesData["companies"] }>) {
	const { scope } = useInsight();
	const rows = countReturnsByFirstProduct(companies, getScopeCode(scope));
	if (rows.length === 0) return null;
	return (
		<InsightPanel
			title="Hvilket første kjøp får bedriftene til å komme tilbake de neste to semestrene?"
			table={
				<InsightTable
					headings={[
						{ label: "Første kjøp" },
						{ label: "Kom tilbake", isRightAligned: true },
						{ label: "Bedrifter", isRightAligned: true },
						{ label: "Andel", isRightAligned: true },
					]}
					rows={rows.map((row) => [
						row.product,
						row.returned,
						row.companies,
						formatShare(row.returned / row.companies),
					])}
				/>
			}
		>
			<BarList
				rows={rows.map((row) => ({
					label: row.product,
					value: `${row.returned} av ${row.companies}`,
					width: row.returned / row.companies,
					detail: <div>{formatShare(row.returned / row.companies)} kjøpte noe igjen</div>,
				}))}
			/>
		</InsightPanel>
	);
}
