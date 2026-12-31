export type LabelCount = { label: string; count: number };

export const MIN_APPLICANT_GROUP = 5;
export const OTHER_APPLICANTS = "Andre";

export function countAccepted(applications: number, accepted: number): number | null {
	const rejectedCount = applications - accepted;
	return Math.min(accepted, rejectedCount) < MIN_APPLICANT_GROUP ? null : accepted;
}

export function sumAdmissions(
	periods: readonly { applications: number; accepted: number | null }[],
) {
	if (periods.length === 0) return null;
	return periods.reduce((total, { applications, accepted }) => ({
		applications: total.applications + applications,
		accepted: total.accepted === null || accepted === null ? null : total.accepted + accepted,
	}));
}

export function countApplicants(labels: readonly string[]): LabelCount[] {
	const counts = new Map<string, number>();
	for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
	const ranked = [...counts]
		.map(([label, count]) => ({ label, count }))
		.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "nb"));
	const largeGroups = ranked.filter(({ count }) => count >= MIN_APPLICANT_GROUP);
	let hiddenCount = labels.length - largeGroups.reduce((total, { count }) => total + count, 0);
	while (hiddenCount > 0 && hiddenCount < MIN_APPLICANT_GROUP) {
		const smallest = largeGroups.pop();
		if (!smallest) return [];
		hiddenCount += smallest.count;
	}
	if (largeGroups.length === 0) return [];
	return hiddenCount === 0
		? largeGroups
		: [...largeGroups, { label: OTHER_APPLICANTS, count: hiddenCount }];
}

export function mergeCounts(lists: readonly (readonly LabelCount[])[]): LabelCount[] {
	const totals = new Map<string, number>();
	for (const { label, count } of lists.flat()) totals.set(label, (totals.get(label) ?? 0) + count);
	return [...totals]
		.map(([label, count]) => ({ label, count }))
		.sort(
			(a, b) =>
				Number(a.label === OTHER_APPLICANTS) - Number(b.label === OTHER_APPLICANTS) ||
				b.count - a.count ||
				a.label.localeCompare(b.label, "nb"),
		);
}
