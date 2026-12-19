"use client";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { formatOsloDate } from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";

import { Callout } from "@workspace/ui/components/products/callout";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import type { Interviewer } from "../model";

export type TimeSuggestion = FunctionReturnType<
	typeof api.admissions.interviews.calendar.suggestTimes
>[number];

export function TimeSuggestions({
	applicationId,
	periodId,
	team,
	onPick,
}: Readonly<{
	applicationId: Id<"admissionApplications">;
	periodId: Id<"admissionPeriods">;
	team: Interviewer[];
	onPick: (suggestion: TimeSuggestion) => void;
}>) {
	const suggestTimes = useAction(api.admissions.interviews.calendar.suggestTimes);
	const [suggestions, setSuggestions] = useState<TimeSuggestion[]>();
	const { pending, error, run } = useAsyncAction();
	const load = () =>
		void run(
			() => suggestTimes({ applicationId, periodId }),
			setSuggestions,
			"Kunne ikke hente ledige tider.",
		);
	if (!suggestions)
		return (
			<div className="grid gap-3">
				{error && <Callout tone="danger">{error}</Callout>}
				<ActionButton
					hint="Finn tider med to ledige intervjuere. Ingenting lagres."
					variant="outline"
					disabled={pending}
					onClick={load}
				>
					{pending ? "Leter etter ledige tider" : "Foreslå tider"}
				</ActionButton>
			</div>
		);
	if (!suggestions.length) return <p>Fant ingen ledige tider med to intervjuere.</p>;
	return (
		<ul className="admissions-suggestions grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
			{suggestions.map((suggestion) => (
				<li
					className="min-w-0"
					key={`${suggestion.startAt}-${suggestion.room}-${suggestion.interviewerIds.join("-")}`}
				>
					<ActionButton
						hint="Åpne dette forslaget for å kontrollere tid, intervjuere og rom."
						variant="outline"
						className="h-auto w-full max-w-full min-w-0 flex-col items-start gap-0.5 py-2 text-left wrap-anywhere whitespace-normal [&_span]:max-w-full"
						onClick={() => onPick(suggestion)}
					>
						<span>{formatOsloDate(suggestion.startAt, "EEE d. MMM HH:mm")}</span>
						<span>{suggestion.room}</span>
						<span className="text-muted-foreground text-sm font-normal">
							{suggestion.interviewerIds
								.map((id) => team.find((person) => person.id === id)?.name)
								.join(" og ")}
							{!suggestion.withinAvailability && (
								<span className="text-foreground block font-medium">
									Utenfor oppgitt tid. Avtal med søkeren først.
								</span>
							)}
						</span>
					</ActionButton>
				</li>
			))}
		</ul>
	);
}
