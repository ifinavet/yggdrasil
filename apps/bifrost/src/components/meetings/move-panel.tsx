"use client";

import { api } from "@workspace/backend/convex/api";
import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { formatSemesterDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { showUndoToast } from "@workspace/ui/components/undo-toast";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import type { Meeting } from "./meeting-overview";
import { type Plan, PlanForm } from "./plan-form";

export function MovePanel({
	meeting,
	onClose,
}: Readonly<{ meeting: Meeting; onClose: () => void }>) {
	const reschedule = useMutation(api.boardMeetings.meetings.reschedule);
	const cancel = useMutation(api.boardMeetings.meetings.cancel);
	const undo = useMutation(api.boardMeetings.meetings.undo);
	const { pending, error, run } = useAsyncAction();
	const { _id: meetingId, date, time, room, status, suggestions } = meeting;

	function offerUndo(message: string) {
		showUndoToast({
			message,
			latestExpiry: Date.now() + UNDO_WINDOW_MS,
			undo: () => undo({ meetingId }),
		});
		onClose();
	}

	async function move(plan: Plan) {
		if (plan.date === date && plan.time === time && plan.room === room) return onClose();
		await reschedule({ meetingId, ...plan });
		offerUndo(
			plan.date === date
				? "Møtet er endret."
				: `Møtet er flyttet til ${formatSemesterDay(plan.date, "longNoYear")}.`,
		);
	}

	return (
		<div className="grid gap-4 border-t bg-muted/40 p-4">
			{suggestions.length > 0 && (
				<div className="grid gap-2">
					<p className="text-sm text-muted-foreground">
						Forslag som ikke kolliderer med helligdager, stengte dager i semesterplanen eller andre
						styremøter:
					</p>
					<div className="flex flex-wrap gap-2">
						{suggestions.map((option) => (
							<Button
								key={option}
								type="button"
								variant="outline"
								disabled={pending}
								onClick={() => void run(() => move({ date: option, time, room }))}
							>
								{capitalize(formatSemesterDay(option))}
							</Button>
						))}
					</div>
				</div>
			)}
			{error && (
				<p role="alert" className="text-sm font-medium text-destructive">
					{error}
				</p>
			)}
			<PlanForm
				id={meetingId}
				plan={{ date, time, room }}
				submitLabel="Lagre endringen"
				submitVariant="outline"
				onSubmit={move}
			>
				<Button type="button" variant="ghost" onClick={onClose}>
					Lukk
				</Button>
				<Button
					type="button"
					variant="ghost"
					className="text-destructive hover:text-destructive sm:ml-auto"
					disabled={pending}
					onClick={() =>
						void run(async () => {
							await cancel({ meetingId });
							offerUndo("Møtet er avlyst.");
						})
					}
				>
					Avlys møtet
				</Button>
			</PlanForm>
			{status === "sent" && (
				<p className="text-sm text-muted-foreground">
					Innkallingen er sendt. Navet Bot skriver endringen i den samme Slack-kanalen.
				</p>
			)}
		</div>
	);
}
