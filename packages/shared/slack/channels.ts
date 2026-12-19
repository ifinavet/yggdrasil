import { osloToday, type SemesterRef, termOfDay } from "../time";

export const SYSTEM_ALERTS_CHANNEL = "C0C5L3JPSE7";

export function admissionsChannelNames(applicationStartAt: number, periodId: string) {
	return channelNames(termOfDay(osloToday(applicationStartAt)), periodId);
}

export function admissionsChannelAliases(applicationStartAt: number, periodId: string) {
	const date = osloToday(applicationStartAt);
	const semester = termOfDay(date);
	const { name, fallbackName } = channelNames(semester, periodId);
	if (date.slice(5, 7) !== "07") return [name, fallbackName] as const;
	const legacy = channelNames({ year: semester.year, term: "autumn" }, periodId);
	return [name, fallbackName, legacy.name, legacy.fallbackName] as const;
}

function channelNames({ term, year }: SemesterRef, periodId: string) {
	const name = `${term === "autumn" ? "h" : "v"}${String(year).slice(-2)}-opptak`;
	return { name, fallbackName: `${name}-${periodId}` };
}
