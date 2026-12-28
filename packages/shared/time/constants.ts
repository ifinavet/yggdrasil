export const OSLO_TIME_ZONE = "Europe/Oslo";

export const AUTUMN_FIRST_MONTH = 7;
export const SPRING_SEMESTER_FIRST_DAY = "01-15";
export const SPRING_SEMESTER_LAST_DAY = "06-15";
export const AUTUMN_SEMESTER_FIRST_DAY = "08-10";
export const AUTUMN_SEMESTER_LAST_DAY = "12-15";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
export const MINUTES_PER_DAY = 24 * 60;

export const DATE_PATTERNS = {
	time: "HH:mm",
	shortDate: "d. MMM",
	shortDateWithYear: "d. MMM yyyy",
	dateTime: "EEEE d. MMMM, HH:mm",
	month: "LLLL",
	monthKey: "yyyy-MM",
	numericDate: "dd.MM.yyyy",
	longDate: "PPP",
	dayMonth: "d. MMMM",
	dayMonthYear: "d. MMMM yyyy",
	weekdayDate: "EEEE d. MMM",
	weekdayDateTime: "EEEE d. MMMM 'kl.' HH:mm",
	fullDateTime: "dd. MMMM yyyy 'kl.' HH:mm",
	inputDateTime: "yyyy-MM-dd'T'HH:mm",
} as const;

export const WORKDAY_LABELS = { 1: "Man", 2: "Tir", 3: "Ons", 4: "Tor", 5: "Fre" } as const;
export const WORKDAYS = Object.keys(WORKDAY_LABELS).map(Number);
