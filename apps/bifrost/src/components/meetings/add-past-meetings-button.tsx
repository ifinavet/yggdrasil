"use client";

import { api } from "@workspace/backend/convex/api";
import { parseArchivedMeetings } from "@workspace/shared/board-meetings";
import { Button } from "@workspace/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { Field, FieldLabel } from "@workspace/ui/components/field";
import { Textarea } from "@workspace/ui/components/textarea";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

const MAX_SHOWN_PROBLEMS = 5;

const meetingCount = (count: number) => `${count} ${count === 1 ? "møte" : "møter"}`;

export function AddPastMeetingsButton() {
	const add = useMutation(api.boardMeetings.archive.add);
	const [open, setOpen] = useState(false);
	const [text, setText] = useState("");
	const { pending, error, run } = useAsyncAction();
	const { meetings, problems } = parseArchivedMeetings(text);
	const shown = [...problems.slice(0, MAX_SHOWN_PROBLEMS), error].filter(Boolean);

	return (
		<>
			<Button variant="outline" size="sm" onClick={() => setOpen(true)}>
				Legg til tidligere møter
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Legg til tidligere møter</DialogTitle>
						<DialogDescription>
							Lim inn rader fra et regneark med dato, referent, ordstyrer, lenke til dokumentet og
							navn på møtet. Skriv e-posten til den som har bruker, og navnet til andre. Skill flere
							med komma.
						</DialogDescription>
					</DialogHeader>
					<form
						className="grid gap-3"
						onSubmit={(event) => {
							event.preventDefault();
							void run(
								() => add({ meetings }),
								({ added, updated }) => {
									toast.success(`${meetingCount(added)} er lagt til, og ${updated} er oppdatert.`);
									setText("");
									setOpen(false);
								},
								"Kunne ikke lagre møtene. Prøv igjen.",
							);
						}}
					>
						<Field data-invalid={problems.length > 0}>
							<FieldLabel htmlFor="past-meetings">Møter</FieldLabel>
							<Textarea
								id="past-meetings"
								value={text}
								disabled={pending}
								onChange={(event) => setText(event.target.value)}
								aria-invalid={problems.length > 0}
								className="field-sizing-fixed h-48 font-mono whitespace-pre"
							/>
						</Field>
						{shown.length > 0 && (
							<ul role="alert" className="grid gap-1 text-sm font-medium text-destructive">
								{shown.map((problem) => (
									<li key={problem}>{problem}</li>
								))}
							</ul>
						)}
						<div>
							<Button
								type="submit"
								disabled={pending || meetings.length === 0 || problems.length > 0}
							>
								{pending ? "Lagrer …" : `Legg til ${meetingCount(meetings.length)}`}
							</Button>
						</div>
					</form>
				</DialogContent>
			</Dialog>
		</>
	);
}
