"use client";

import type { api } from "@workspace/backend/convex/api";
import type { EventsListGuideStep } from "@workspace/shared/events/guide";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { Fold } from "@workspace/ui/components/fold";
import { SearchField } from "@workspace/ui/components/search-field";
import { Heading } from "@workspace/ui/components/title";
import type { Preloaded } from "convex/react";
import { ClipboardList, Plus } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useMemo, useState } from "react";
import { buildSearchFolds } from "@/lib/search";
import { EventsListGuideHint, EventsListGuideProvider, EventsListGuideReplay } from "../guide";
import SelectSemester from "../select-semester";
import SelectedEvents from "../selected-events";
import { EventsTable } from "./events-table";
import { OrganizedEventCard } from "./organized-event-card";
import { type OverviewEvent, splitIntoSections } from "./sections";

function SectionTitle({ children }: Readonly<{ children: ReactNode }>) {
	return <h3 className="mt-7 mb-3 text-base font-semibold">{children}</h3>;
}

export function EventsOverview({
	events,
	now,
	isAdmin,
	preloadedPossibleSemesters,
}: Readonly<{
	events: OverviewEvent[];
	now: number;
	isAdmin: boolean;
	preloadedPossibleSemesters: Preloaded<typeof api.events.queries.getPossibleSemesters>;
}>) {
	const [search, setSearch] = useState("");

	const { mine, upcoming, past, unpublished } = useMemo(
		() => splitIntoSections(events, now, search),
		[events, now, search],
	);
	const searchFold = buildSearchFolds(search);
	const guideSteps = useMemo(() => {
		const steps = new Set<EventsListGuideStep>(["search", "semester", "create"]);
		if (mine.length > 0) steps.add("mine");
		if (past.length > 0) steps.add("past");
		return steps;
	}, [mine.length, past.length]);

	return (
		<EventsListGuideProvider available={guideSteps}>
			<div className="flex flex-wrap items-center gap-2">
				<Heading>Arrangementer</Heading>
				<EventsListGuideReplay />
				<span className="flex-1" />
				<EventsListGuideHint step="search">
					<div className="w-full sm:w-80">
						<SearchField
							value={search}
							onChange={setSearch}
							placeholder="Arrangement, bedrift eller person"
						/>
					</div>
				</EventsListGuideHint>
				<EventsListGuideHint step="semester">
					<div>
						<SelectSemester preloadedPossibleSemesters={preloadedPossibleSemesters} />
					</div>
				</EventsListGuideHint>
				<SelectedEvents />
				{isAdmin && (
					<ActionButton
						asChild
						hint="Tilbakemeldingsskjemaer og trekning"
						variant="outline"
						size="icon"
					>
						<Link href="/events/feedback-forms" aria-label="Tilbakemeldingsskjemaer og trekning">
							<ClipboardList aria-hidden />
						</Link>
					</ActionButton>
				)}
				<EventsListGuideHint step="create">
					<Button asChild>
						<Link href="/events/new-event">
							<Plus className="size-4" /> Lag et nytt arrangement
						</Link>
					</Button>
				</EventsListGuideHint>
			</div>

			{mine.length > 0 ? (
				<>
					<EventsListGuideHint step="mine">
						<div className="w-fit">
							<SectionTitle>Dine bedriftspresentasjoner</SectionTitle>
						</div>
					</EventsListGuideHint>
					<div className="grid gap-6 sm:grid-cols-[repeat(auto-fill,22rem)]">
						{mine.map((event) => (
							<OrganizedEventCard key={event._id} event={event} />
						))}
					</div>
				</>
			) : null}

			{upcoming.length > 0 ? (
				<>
					<SectionTitle>Andre bedriftspresentasjoner</SectionTitle>
					<Box className="overflow-hidden">
						<EventsTable events={upcoming} now={now} />
					</Box>
				</>
			) : null}

			{past.length > 0 ? (
				<Fold
					key={`past-${searchFold.key}`}
					className="mt-3"
					title={
						<EventsListGuideHint step="past">
							<span>Gjennomført</span>
						</EventsListGuideHint>
					}
					open={searchFold.open}
				>
					<EventsTable events={past} now={now} hasFeedbackColumn />
				</Fold>
			) : null}

			{unpublished.length > 0 ? (
				<Fold
					key={`unpublished-${searchFold.key}`}
					className="mt-3"
					title="Upubliserte"
					open={searchFold.open}
				>
					<EventsTable events={unpublished} now={now} />
				</Fold>
			) : null}
		</EventsListGuideProvider>
	);
}
