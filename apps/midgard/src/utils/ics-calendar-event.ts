"use client";

import { DEFAULT_EVENT_DURATION_MS, toCompactUtc } from "./calendar-links";

function extractPlainText(html: string): string {
	const el = document.createElement("div");
	el.innerHTML = html;
	const text = el.innerText || el.textContent || "";
	return text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").trim();
}

function escapeICSText(text: string): string {
	return text
		.replaceAll("\\", "\\\\")
		.replaceAll(/\r\n|\n|\r/g, String.raw`\n`)
		.replaceAll(",", String.raw`\,`)
		.replaceAll(";", String.raw`\;`);
}

export default function createCalendarEventIcs(
	title: string,
	description: string,
	location: string,
	eventStart: number,
) {
	const startTime = toCompactUtc(eventStart);
	const endTime = toCompactUtc(eventStart + DEFAULT_EVENT_DURATION_MS);
	const uid = `${Date.now()}@ifinavet.no`;
	const dtstamp = toCompactUtc(Date.now());
	const plainDescription = escapeICSText(extractPlainText(description));

	const icsContent = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//IFI-Navet//NO
BEGIN:VEVENT
UID:${uid}
DTSTAMP:${dtstamp}
SUMMARY:${escapeICSText(title)}
DESCRIPTION:${escapeICSText(`${plainDescription}\n\nNB! Slutt tid kan avike fra det som står.`)}
LOCATION:${escapeICSText(location)}
DTSTART:${startTime}
DTEND:${endTime}
END:VEVENT
END:VCALENDAR`;

	const blob = new Blob([icsContent], {
		type: "text/calendar;charset=utf-8",
	});
	const url = URL.createObjectURL(blob);

	const safeTitle = title.replace(/[^a-z0-9]/gi, "_").toLowerCase();
	const filename = `${safeTitle || "event"}.ics`;

	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	document.body.appendChild(link);
	link.click();
	link.remove();
	URL.revokeObjectURL(url);
}
