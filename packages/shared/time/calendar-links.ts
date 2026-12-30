export function toCompactUtc(epochMillis: number): string {
	return new Date(epochMillis).toISOString().replaceAll(/-|:|\.\d+/g, "");
}

export function buildGoogleCalendarUrl({
	title,
	location,
	eventStart,
	eventEnd,
	url,
}: {
	title: string;
	location: string;
	eventStart: number;
	eventEnd: number;
	url: string;
}): string {
	const params = new URLSearchParams({
		action: "TEMPLATE",
		text: title,
		dates: `${toCompactUtc(eventStart)}/${toCompactUtc(eventEnd)}`,
		details: url,
		location,
	});
	return `https://calendar.google.com/calendar/render?${params}`;
}
