"use client";

import { formatDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { DatePicker } from "@workspace/ui/components/date-picker";
import { Label } from "@workspace/ui/components/label";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import type { Meeting } from "./meeting-overview";
import { useMeetingEdits } from "./use-meeting-edits";

export function MovePanel({
	meeting,
	onClose,
}: Readonly<{ meeting: Meeting; onClose: () => void }>) {
	const { changePlan, cancelMeeting } = useMeetingEdits(meeting);
	const { isPending, error, run } = useAsyncAction();
	const { _id, date, status, suggestions } = meeting;
	const dateId = `${_id}-date`;
	const moveMeeting = (next: string) => {
		if (next && next !== date) void run(() => changePlan({ date: next }), onClose);
	};

	return (
		<div className="grid gap-4 border-t bg-muted/40 p-4 text-sm">
			{suggestions.length > 0 && (
				<div className="grid gap-2">
					<p className="text-muted-foreground">
						Forslag som ikke kolliderer med helligdager, stengte dager i semesterplanen eller andre
						styremøter:
					</p>
					<div className="flex flex-wrap gap-2">
						{suggestions.map((option) => (
							<Button
								key={option}
								type="button"
								variant="outline"
								disabled={isPending}
								onClick={() => moveMeeting(option)}
							>
								{capitalize(formatDay(option))}
							</Button>
						))}
					</div>
				</div>
			)}
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div className="grid w-48 gap-2">
					<Label htmlFor={dateId}>Annen dato</Label>
					<DatePicker
						id={dateId}
						value={date}
						onChange={moveMeeting}
						disabled={isPending}
						disabledDays={{ before: new Date() }}
					/>
				</div>
				<div className="flex gap-2">
					<Button type="button" variant="ghost" onClick={onClose}>
						Lukk
					</Button>
					<Button
						type="button"
						variant="ghost"
						className="text-destructive hover:text-destructive"
						disabled={isPending}
						onClick={() => void run(cancelMeeting, onClose)}
					>
						Avlys møtet
					</Button>
				</div>
			</div>
			{error && (
				<p role="alert" className="font-medium text-destructive">
					{error}
				</p>
			)}
			{status === "sent" && (
				<p className="text-muted-foreground">
					Innkallingen er sendt. Navet Bot skriver endringen i den samme Slack-kanalen.
				</p>
			)}
		</div>
	);
}
