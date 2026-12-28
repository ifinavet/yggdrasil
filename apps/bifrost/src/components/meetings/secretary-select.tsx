"use client";

import { api } from "@workspace/backend/convex/api";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import type { MeetingDetails } from "./meeting-details";
import { useUndo } from "./use-undo";

export function SecretarySelect({
	meeting: { _id: meetingId, secretary },
	secretaryId,
	board,
}: Readonly<Pick<MeetingDetails, "meeting" | "secretaryId" | "board">>) {
	const setSecretary = useMutation(api.boardMeetings.meetings.setSecretary);
	const offerUndo = useUndo(meetingId);
	const { pending, error, run } = useAsyncAction();
	const selected = board.find(({ userId }) => userId === secretaryId);

	return (
		<div className="grid gap-1">
			<Select
				value={selected?.userId ?? ""}
				disabled={pending}
				onValueChange={(value) => {
					const member = board.find(({ userId }) => userId === value);
					if (!member) return;
					void run(async () => {
						await setSecretary({ meetingId, userId: member.userId });
						offerUndo(`${member.name} er referent.`);
					});
				}}
			>
				<SelectTrigger size="sm" aria-label="Referent" className="min-w-36">
					<SelectValue placeholder={secretary ?? "Ikke valgt"} />
				</SelectTrigger>
				<SelectContent>
					{board.map(({ userId, name }) => (
						<SelectItem key={userId} value={userId}>
							{name}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
		</div>
	);
}
