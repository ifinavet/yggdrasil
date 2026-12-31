import { api } from "@workspace/backend/convex/api";
import {
	formatOsloMonthName,
	formatSemesterLabel,
	getEventSemester,
	MONTH_NAMES,
} from "@workspace/shared/time";
import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { Heading, Title } from "@workspace/ui/components/title";
import { fetchQuery } from "convex/nextjs";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import EventsList from "@/components/events/events-list";
import MonthSelector from "@/components/events/month-selector";
import EventCardSkeleton from "@/components/loaders/event-card-skeleton";
import TitleSkeleton from "@/components/loaders/title-skeleton";
import { findNextEventMonth, splitUpcomingPast } from "@/lib/events-feed";

export const metadata: Metadata = {
	title: "Arrangementer",
	description:
		"Bedriftspresentasjoner eller workshops for informatikkstudenter ved Universitetet i Oslo.",
	alternates: { canonical: "/events" },
};

export default function EventsPage() {
	return (
		<Suspense fallback={<EventsFallback />}>
			<EventsContent />
		</Suspense>
	);
}

function EventsFallback() {
	return (
		<div className="grid gap-4">
			<TitleSkeleton />
			<div className="mx-6 flex max-w-7xl flex-col gap-6 md:mx-auto md:w-3/5">
				{buildPlaceholderKeys("event-card", 3).map((key) => (
					<EventCardSkeleton key={key} />
				))}
			</div>
		</div>
	);
}

async function EventsContent() {
	const searchParamsHeader = (await headers()).get("x-searchParams");
	let searchParams: URLSearchParams | undefined;
	if (searchParamsHeader) searchParams = new URLSearchParams(searchParamsHeader);
	const isExternalEvents = searchParams?.get("external") === "true";

	const events = await fetchQuery(api.events.queries.getCurrentSemester, {
		isExternal: isExternalEvents,
	});
	const now = Date.now();
	const semester = getEventSemester(now);

	const months = Object.keys(events).sort(
		(a, b) => MONTH_NAMES.indexOf(a.toLowerCase()) - MONTH_NAMES.indexOf(b.toLowerCase()),
	);

	const nextEventMonth = findNextEventMonth(events, now) ?? formatOsloMonthName(now);
	const selectedMonth = searchParams?.get("month")?.toLowerCase();

	const activeMonth =
		[selectedMonth, nextEventMonth].find((month) => month && months.includes(month)) ??
		months[0] ??
		nextEventMonth;

	const { upcoming, past } = splitUpcomingPast(events[activeMonth] ?? [], now);

	return (
		<div className="relative h-full">
			<div
				className="pointer-events-none absolute inset-0 bg-[url(/Ns.svg)] mask-t-from-85% bg-cover bg-center dark:opacity-30"
				aria-hidden="true"
			/>
			<div className="relative z-10 grid gap-4">
				<Title hasUnderline={false} className="mb-0">
					Arrangementer
				</Title>
				<Heading as="h3" className="text-center text-foreground/80">
					{formatSemesterLabel(semester)}
				</Heading>
			</div>

			<div className="relative z-10">
				<MonthSelector activeMonth={activeMonth} months={months} />
			</div>
			<div className="relative z-10 py-4">
				<EventsList upcoming={upcoming} past={past} />
			</div>
		</div>
	);
}
