import { DECLINE_REASONS, type DeclineReason } from "../semester/labels";
import { DECLINE_REASONS_FROM } from "./semesters";

export type OfferDecline = {
	code: string;
	orgNumber: string;
	at: number;
	reason: DeclineReason | null;
};

export type DeclineCounts = {
	reasons: Record<DeclineReason, number>;
	withoutReason: number;
	beforeReasons: number;
};

export type SemesterDeclines = DeclineCounts & { code: string };

function emptyCounts(): DeclineCounts {
	return {
		reasons: { date: 0, price: 0, no_capacity: 0, other: 0 },
		withoutReason: 0,
		beforeReasons: 0,
	};
}

export function countDeclines(declines: readonly OfferDecline[]): SemesterDeclines[] {
	const perCompany = new Map<string, OfferDecline>();
	for (const decline of [...declines].sort((a, b) => a.at - b.at)) {
		const key = `${decline.code}|${decline.orgNumber}`;
		const reason = decline.reason ?? perCompany.get(key)?.reason ?? null;
		perCompany.set(key, { ...decline, reason });
	}
	const bySemester = new Map<string, SemesterDeclines>();
	for (const { code, at, reason } of perCompany.values()) {
		const entry = bySemester.get(code) ?? { code, ...emptyCounts() };
		if (reason) entry.reasons[reason] += 1;
		else {
			entry.withoutReason += 1;
			if (at < DECLINE_REASONS_FROM) entry.beforeReasons += 1;
		}
		bySemester.set(code, entry);
	}
	return [...bySemester.values()];
}

export function sumDeclines(semesters: readonly SemesterDeclines[]): DeclineCounts {
	const total = emptyCounts();
	for (const entry of semesters) {
		for (const reason of DECLINE_REASONS) total.reasons[reason] += entry.reasons[reason];
		total.withoutReason += entry.withoutReason;
		total.beforeReasons += entry.beforeReasons;
	}
	return total;
}
