import type { Doc } from "../_generated/dataModel";

export type Sponsorship = Pick<Doc<"companies">, "mainSponsor" | "sponsorPeriods">;
type SponsorPeriod = NonNullable<Sponsorship["sponsorPeriods"]>[number];

export type SponsorStatus = "exempt" | "billable" | "reconcile";

function resolveSponsorPeriods({ mainSponsor, sponsorPeriods = [] }: Sponsorship, now: number) {
	if (mainSponsor && sponsorPeriods.length === 0) {
		return [{ from: now, startUnknown: true }] satisfies SponsorPeriod[];
	}
	return sponsorPeriods;
}

export function getSponsorStatus(company: Sponsorship | null, eventStart: number): SponsorStatus {
	if (!company) return "reconcile";
	const periods: SponsorPeriod[] = resolveSponsorPeriods(company, Date.now());
	if (
		periods.some(
			({ from, until }) => eventStart >= from && (until === undefined || eventStart < until),
		)
	) {
		return "exempt";
	}
	return periods.some(({ from, startUnknown }) => startUnknown && eventStart < from)
		? "reconcile"
		: "billable";
}

export function isActiveSponsor(company: Sponsorship | null | undefined, at: number): boolean {
	return !!company && getSponsorStatus(company, at) !== "billable";
}

export function startSponsorPeriod(company: Sponsorship, now: number) {
	const periods: SponsorPeriod[] = resolveSponsorPeriods(company, now);
	const openPeriod = periods.find(({ until }) => until === undefined);
	return {
		from: openPeriod?.from ?? now,
		sponsorPeriods: openPeriod ? periods : [...periods, { from: now }],
	};
}

export function endSponsorPeriod(company: Sponsorship, now: number): SponsorPeriod[] {
	return resolveSponsorPeriods(company, now).map((period: SponsorPeriod) => ({
		...period,
		until: period.until ?? now,
	}));
}

export function confirmSponsorPeriod(
	company: Sponsorship,
	confirmedStart: number,
	confirmation: NonNullable<SponsorPeriod["confirmation"]>,
): SponsorPeriod[] | null {
	const periods: SponsorPeriod[] = resolveSponsorPeriods(company, confirmation.confirmedAt);
	const unknownPeriod = periods.find(({ startUnknown }) => startUnknown);
	if (!unknownPeriod || confirmedStart > unknownPeriod.from) return null;
	return periods.map((period) =>
		period === unknownPeriod ? { from: confirmedStart, until: period.until, confirmation } : period,
	);
}
