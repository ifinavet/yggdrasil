"use client";

import { api } from "@workspace/backend/convex/api";
import { formatSemesterDay } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { useMutation, useQuery } from "convex/react";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PlanForm } from "./plan-form";

export function NewMeetingButton() {
	const settings = useQuery(api.boardMeetings.settings.get, {});
	const create = useMutation(api.boardMeetings.meetings.create);
	const [open, setOpen] = useState(false);

	return (
		<>
			<Button variant="outline" disabled={!settings} onClick={() => setOpen(true)}>
				<Plus aria-hidden /> Nytt møte
			</Button>
			{settings && (
				<Dialog open={open} onOpenChange={setOpen}>
					<DialogContent>
						<DialogHeader>
							<DialogTitle>Nytt møte</DialogTitle>
							<DialogDescription>
								Innkallingen sendes {settings.noticeDays} dager før, eller med en gang hvis møtet er
								tidligere enn det.
							</DialogDescription>
						</DialogHeader>
						<PlanForm
							id="new-meeting"
							plan={{ date: "", time: settings.time, room: settings.room }}
							submitLabel="Opprett møtet"
							onSubmit={async (plan) => {
								await create(plan);
								toast.success(`Møtet ${formatSemesterDay(plan.date, "longNoYear")} er opprettet.`);
								setOpen(false);
							}}
						/>
					</DialogContent>
				</Dialog>
			)}
		</>
	);
}
