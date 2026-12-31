"use client";
import { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog";
import { Note } from "@workspace/ui/components/note";
import { SearchSelect, type SearchSelectItem } from "@workspace/ui/components/search-select";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useAction, useMutation } from "convex/react";
import { RefreshCw } from "lucide-react";
import { useState } from "react";

export function CalendarDialog({
	period,
	interviewers,
	onClose,
}: Readonly<{
	period: Doc<"admissionPeriods">;
	interviewers: { id: Id<"users">; name: string; image: string }[];
	onClose: () => void;
}>) {
	const sources = useAction(api.admissions.interviews.calendar.sources);
	const save = useMutation(api.admissions.board.updateSettings);
	const [calendars, setCalendars] = useState<
		Record<string, { items: SearchSelectItem[]; selectedIds: string[] }>
	>({});
	const { isPending, error, run } = useAsyncAction();
	function refreshCalendars(id: Id<"users">) {
		return run(
			async () => {
				const result = await sources({ periodId: period._id, interviewerId: id });
				setCalendars((value) => ({
					...value,
					[id]: {
						items: result.map((calendar) => ({
							id: calendar.id,
							label: calendar.name,
							disabledReason: calendar.readable ? undefined : "Mangler tilgang",
						})),
						selectedIds: result
							.filter((calendar) => calendar.selected && calendar.readable)
							.map((calendar) => calendar.id),
					},
				}));
			},
			undefined,
			"Kunne ikke hente kalenderne.",
		);
	}
	const ready = period.interviewers.filter(
		(person) => (calendars[person.userId]?.selectedIds ?? person.selectedCalendarIds).length > 0,
	).length;
	function saveCalendars() {
		return run(
			async () => {
				await save({
					periodId: period._id,
					expectedRevision: period.revision,
					settings: {},
					interviewers: period.interviewers.map((person) => ({
						...person,
						selectedCalendarIds:
							calendars[person.userId]?.selectedIds ?? person.selectedCalendarIds,
					})),
				});
				onClose();
			},
			undefined,
			"Kunne ikke lagre kalendervalget.",
		);
	}
	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			<DialogContent
				aria-describedby={undefined}
				className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"
			>
				<DialogHeader>
					<DialogTitle>Kalendere</DialogTitle>
				</DialogHeader>
				<Note>
					<strong>Viktig før dere finner intervjutider</strong>
					<p>
						Be hver intervjuer gå grundig gjennom alle intervjudagene i Google Kalender på
						ifinavet.no-kontoen. Marker alt som ikke passer som «Opptatt», også undervisning,
						reisetid og pauser.
					</p>
					<p>
						Hent og velg kalenderen for hver intervjuer nedenfor. Velg også timeplanen og private
						kalendere hvis de er lagt til. Planleggeren regner tid som ikke er blokkert i de valgte
						kalenderne som ledig.
					</p>
				</Note>
				<a
					href="https://calendar.google.com/"
					target="_blank"
					rel="noreferrer"
					className="underline"
				>
					Åpne Google Kalender
				</a>
				{error && (
					<p role="alert" className="text-destructive">
						{error}
					</p>
				)}
				<output>{ready} intervjuere har valgt kalender. Det trengs minst to.</output>
				{interviewers.map((person) => {
					const selection = calendars[person.id];
					return (
						<section key={person.id} className="grid gap-3">
							<div className="flex items-center gap-3">
								<Avatar>
									<AvatarImage src={person.image} alt="" />
									<AvatarFallback>{person.name.charAt(0)}</AvatarFallback>
								</Avatar>
								<h3 id={`calendar-person-${person.id}`} className="flex-1 font-medium">
									{person.name}
								</h3>
								{!selection && (
									<span className="text-sm text-muted-foreground">
										{period.interviewers.find((member) => member.userId === person.id)
											?.selectedCalendarIds.length ?? 0}{" "}
										valgt
									</span>
								)}
								<ActionButton
									hint="Hent kalenderne som denne intervjueren kan dele."
									variant="outline"
									disabled={isPending}
									onClick={() => void refreshCalendars(person.id)}
									aria-label={`Hent kalendere for ${person.name}`}
								>
									<RefreshCw />
									Hent kalendere
								</ActionButton>
							</div>
							{selection && (
								<SearchSelect
									multiple
									aria-labelledby={`calendar-person-${person.id}`}
									items={selection.items}
									value={selection.selectedIds}
									onChange={(selectedIds) =>
										setCalendars((current) => ({
											...current,
											[person.id]: { ...selection, selectedIds },
										}))
									}
									disabled={isPending}
									placeholder="Velg kalendere"
									searchPlaceholder="Søk etter kalender"
								/>
							)}
						</section>
					);
				})}
				<ActionButton
					hint="Bruk de valgte kalenderne neste gang styret finner tider."
					disabled={isPending}
					onClick={() => void saveCalendars()}
				>
					Lagre kalendere
				</ActionButton>
			</DialogContent>
		</Dialog>
	);
}
