"use client";

import type { api } from "@workspace/backend/convex/api";
import { returnsByFirstProduct, topCompanyShare } from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import { HOUR_MS } from "@workspace/shared/time";
import type { FunctionReturnType } from "convex/server";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	INSIGHT_NEUTRAL_COLOR,
	PRIMARY_SERIES_COLOR,
} from "@/components/common/chart-colors";
import { RowShell, Rows, Track } from "./bars";
import { formatHours, formatShare, niceCeiling, wholePercent } from "./format";
import { scopeCode, useInsight } from "./insight-context";
import { InsightPanel, InsightTable } from "./insight-panel";
import { type TrendColumn, TrendPanel } from "./trend-chart";

type CompaniesData = FunctionReturnType<typeof api.engagement.insight.companies>;
type Offers = CompaniesData["plan"][number]["offers"];

function payingLabel(paying: number) {
	if (paying === 0) return null;
	return `${paying} ${paying === 1 ? "bedrift" : "bedrifter"} betalte`;
}

function countOffers({ accepted, newDate, declined, pending }: Offers) {
	return accepted + newDate + declined + pending;
}

export function CompanyOffers({
	plan,
	columns,
}: Readonly<{ plan: CompaniesData["plan"]; columns: readonly TrendColumn[] }>) {
	const { scope, season } = useInsight();
	const byCode = new Map(plan.map(({ code, offers }) => [code, offers]));
	const offers = columns.map((column) => {
		const found = byCode.get(column.code);
		return found && countOffers(found) > 0 ? found : null;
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
	const shared = { selectedCode: scopeCode(scope), season, half: true } as const;
	return (
		<div className="grid gap-4 max-md:gap-3 md:grid-cols-2">
			<TrendPanel
				title="Hva svarer bedriftene på tilbud?"
				kind="bar"
				stacked
				data={{
					columns,
					series: answers.map(({ key, name, color }) => ({
						key,
						name,
						color,
						values: offers.map((entry) => entry?.[key] ?? null),
					})),
					bases: offers.map((entry) =>
						entry
							? `${formatShare(entry.accepted / countOffers(entry))} av ${countOffers(entry)} tilbud ga ja`
							: null,
					),
				}}
				max={niceCeiling(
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
					bases: offers.map((entry) =>
						entry ? `${countOffers(entry) - entry.pending} svar` : null,
					),
				}}
				max={niceCeiling(Math.max(1, ...waits.map((hours) => hours ?? 0)) * 1.15, 48)}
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
	const shares = columns.map(({ code }) => topCompanyShare(companies, code));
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
				bases: shares.map(({ paying }) => payingLabel(paying)),
			}}
			min={0}
			max={100}
			format={wholePercent}
			selectedCode={scopeCode(scope)}
			season={season}
			half
		/>
	);
}

export function FirstProductReturns({
	companies,
}: Readonly<{ companies: CompaniesData["companies"] }>) {
	const { scope } = useInsight();
	const rows = returnsByFirstProduct(companies, scopeCode(scope));
	if (rows.length === 0) return null;
	return (
		<InsightPanel
			title="Hvilket første kjøp får bedriftene til å komme tilbake de neste to semestrene?"
			table={
				<InsightTable
					head={[
						{ label: "Første kjøp" },
						{ label: "Kom tilbake", right: true },
						{ label: "Bedrifter", right: true },
						{ label: "Andel", right: true },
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
			<Rows>
				{rows.map((row) => (
					<RowShell
						key={row.product}
						label={row.product}
						value={`${row.returned} av ${row.companies}`}
						tip={
							<div>
								<b className="font-semibold">{row.product}</b>
								<div>{formatShare(row.returned / row.companies)} kjøpte noe igjen</div>
							</div>
						}
					>
						<Track width={row.returned / row.companies} height={12} />
					</RowShell>
				))}
			</Rows>
		</InsightPanel>
	);
}
