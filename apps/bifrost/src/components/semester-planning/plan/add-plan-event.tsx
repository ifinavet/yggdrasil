"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import {
	Command,
	CommandEmpty,
	CommandInput,
	CommandItem,
	CommandList,
} from "@workspace/ui/components/command";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { useMutation, useQuery } from "convex/react";
import { CalendarPlus, Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { formatShortDayTitle } from "../format";

export function AddPlanEventButton({ semester }: Readonly<{ semester: Doc<"semesters"> }>) {
	const [open, setOpen] = useState(false);
	const [pending, setPending] = useState(false);
	const candidates = useQuery(
		api.semesterPlanning.planEvents.queries.candidates,
		open ? { semesterId: semester._id } : "skip",
	);
	const addEvent = useMutation(api.semesterPlanning.planEvents.mutations.addEvent);
	const importFromCalendar = useMutation(
		api.semesterPlanning.planEvents.mutations.importFromCalendar,
	);

	const add = async (eventId: Id<"events">, title: string) => {
		setPending(true);
		try {
			await addEvent({ semesterId: semester._id, eventId });
			toast.success(`«${title}» er lagt til i planen.`);
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke legge arrangementet til i planen."));
		} finally {
			setPending(false);
		}
	};

	const importAll = async () => {
		setPending(true);
		try {
			const { added } = await importFromCalendar({ semesterId: semester._id });
			toast.success(
				added === 1
					? "Ett arrangement er lagt til i planen."
					: `${added} arrangementer er lagt til i planen.`,
			);
			setOpen(false);
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke importere arrangementene."));
		} finally {
			setPending(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<Button variant="outline" onClick={() => setOpen(true)}>
				<CalendarPlus aria-hidden /> Legg til arrangement
			</Button>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Legg til arrangement i planen</DialogTitle>
					<DialogDescription>
						Arrangementer i semesterets periode som ikke er i en plan ennå. Arrangementet beholdes
						som det er; det vises bare i planen på dagen det starter.
					</DialogDescription>
				</DialogHeader>

				<Box as={Command} tone="plain">
					<CommandInput placeholder="Søk etter arrangement eller bedrift" />
					<CommandList className="max-h-72">
						{candidates ? (
							<CommandEmpty>
								Ingen arrangementer i perioden som ikke allerede er i planen.
							</CommandEmpty>
						) : (
							<LoadingRegion label="Henter arrangementer">
								<ListSkeleton rows={3} className="rounded-none border-0" />
							</LoadingRegion>
						)}
						{(candidates ?? []).map((event) => (
							<CommandItem
								key={event._id}
								value={event._id}
								keywords={[event.title, event.companyName, formatShortDayTitle(event.date)]}
								disabled={pending}
								onSelect={() => void add(event._id, event.title)}
								className="flex items-center justify-between gap-3"
							>
								<span className="min-w-0">
									<span className="block truncate font-medium">{event.title}</span>
									<span className="block truncate text-xs text-muted-foreground">
										{event.companyName}
										{!event.published && " · Ikke publisert"}
									</span>
								</span>
								<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
									{formatShortDayTitle(event.date)}
								</span>
							</CommandItem>
						))}
					</CommandList>
				</Box>

				<DialogFooter className="sm:justify-between">
					{candidates && candidates.length > 0 ? (
						<Button variant="outline" disabled={pending} onClick={() => void importAll()}>
							<Download aria-hidden />
							Importer alle {candidates.length}
						</Button>
					) : (
						<span />
					)}
					<Button variant="ghost" onClick={() => setOpen(false)}>
						Lukk
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
