import { getDayTerm, getOsloDay, type SemesterRef } from "../time";

export const SYSTEM_ALERTS_CHANNEL = "C0C5L3JPSE7";

export function buildAdmissionsChannelNames(applicationStartAt: number, periodId: string) {
	return buildChannelNames(getDayTerm(getOsloDay(applicationStartAt)), periodId);
}

export function listAdmissionsChannelAliases(applicationStartAt: number, periodId: string) {
	const date = getOsloDay(applicationStartAt);
	const semester = getDayTerm(date);
	const { name, fallbackName } = buildChannelNames(semester, periodId);
	if (date.slice(5, 7) !== "07") return [name, fallbackName] as const;
	const legacy = buildChannelNames({ year: semester.year, term: "autumn" }, periodId);
	return [name, fallbackName, legacy.name, legacy.fallbackName] as const;
}

function buildChannelNames({ term, year }: SemesterRef, periodId: string) {
	const name = `${term === "autumn" ? "h" : "v"}${String(year).slice(-2)}-opptak`;
	return { name, fallbackName: `${name}-${periodId}` };
}
