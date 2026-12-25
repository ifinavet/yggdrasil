import type { Doc } from "../_generated/dataModel";

type Sponsorship = Pick<Doc<"companies">, "mainSponsor" | "sponsorPeriods">;

export function isSponsorExempt(company: Sponsorship, eventStart: number): boolean {
	const periods = company.sponsorPeriods ?? [];
	if (company.mainSponsor && periods.length === 0) return eventStart >= Date.now();
	return periods.some(
		({ from, until }) => eventStart >= from && (until === undefined || eventStart < until),
	);
}

export function startSponsorPeriod({ sponsorPeriods = [] }: Sponsorship, now: number) {
	const current = sponsorPeriods.find(({ until }) => until === undefined);
	return {
		from: current?.from ?? now,
		sponsorPeriods: current ? sponsorPeriods : [...sponsorPeriods, { from: now }],
	};
}

export function endSponsorPeriod({ sponsorPeriods }: Sponsorship, now: number) {
	return sponsorPeriods?.map((period) => ({ ...period, until: period.until ?? now }));
}
