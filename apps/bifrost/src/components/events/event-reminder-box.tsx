"use client";

import { EditorContent } from "@tiptap/react";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { REMINDER_INFO_MAX_LENGTH } from "@workspace/shared/events/reminder";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { CharacterCount } from "@workspace/ui/components/character-count";
import { Field, FieldDescription, FieldLabel } from "@workspace/ui/components/field";
import { Heading } from "@workspace/ui/components/title";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useInlineRegion } from "@workspace/ui/hooks/use-inline-region";
import { cn } from "@workspace/ui/lib/utils";
import { useAction, useMutation, useQuery } from "convex/react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { EditorMenu } from "@/components/common/forms/markdown-editor/markdown-editor";
import { useContentEditor } from "@/components/common/forms/markdown-editor/use-content-editor";

type Preview = { subject: string; html: string; recipients: number };

export function EventReminderBox({
	eventId,
	onClose,
}: Readonly<{ eventId: Id<"events">; onClose: () => void }>) {
	const reminder = useQuery(api.events.reminders.queries.getEventReminders, { eventId });
	return (
		reminder && (
			<ReminderForm
				eventId={eventId}
				savedInfo={reminder.info}
				isSent={reminder.approvedAt !== null}
				onClose={onClose}
			/>
		)
	);
}

function ReminderForm({
	eventId,
	savedInfo,
	isSent,
	onClose,
}: Readonly<{
	eventId: Id<"events">;
	savedInfo: string;
	isSent: boolean;
	onClose: () => void;
}>) {
	const region = useInlineRegion<HTMLElement>(onClose);
	const headingId = useId();
	const [infoText, setInfoText] = useState(savedInfo);
	const editor = useContentEditor({
		placeholder: "",
		initialContent: savedInfo,
		onContentChange: setInfoText,
		isMarkdown: true,
	});
	const { isPending, run } = useAsyncAction(toast.error);
	const [preview, setPreview] = useState<Preview | null>(null);
	const saveInfo = useMutation(api.events.reminders.mutations.saveReminderInfo);
	const approve = useMutation(api.events.reminders.mutations.approveEventReminder);
	const loadPreview = useAction(api.events.reminders.emails.previewEventReminder);
	const showPreview = (next: Preview | null) => {
		setPreview(next);
		region.current?.focus();
	};
	const isInfoOversized = infoText.length > REMINDER_INFO_MAX_LENGTH;

	const onSave = () =>
		run(
			() => saveInfo({ eventId, text: infoText }),
			() => {
				toast.success("Informasjonen er lagret.");
				onClose();
			},
			"Kunne ikke lagre informasjonen. Prøv igjen.",
		);

	const onReview = () =>
		run(
			() => loadPreview({ eventId, info: infoText }),
			(result) => {
				if (result) showPreview(result);
				else toast.error("Påminnelsen kan ikke sendes for dette arrangementet.");
			},
			"Kunne ikke lage forhåndsvisning. Prøv igjen.",
		);

	const onSend = () =>
		run(
			() => approve({ eventId, text: infoText }),
			() => {
				toast.success("Påminnelsen sendes nå.");
				onClose();
			},
			"Kunne ikke sende påminnelsen. Prøv igjen.",
		);

	return (
		<Box
			as="section"
			ref={region}
			aria-labelledby={headingId}
			className="grid max-w-3xl grid-cols-1 gap-4 p-4"
		>
			{preview ? (
				<>
					<div className="grid gap-1.5">
						<Heading id={headingId} size="lg" className="wrap-anywhere">
							{preview.subject}
						</Heading>
						<p className="text-sm text-muted-foreground">
							Påminnelsen går til {preview.recipients} påmeldte nå, og kan bare sendes én gang.
						</p>
					</div>
					<iframe
						title="Forhåndsvisning av påminnelsen"
						srcDoc={preview.html}
						sandbox=""
						className="h-[50dvh] w-full rounded-md border bg-white sm:h-[60vh]"
					/>
					<div className="flex flex-wrap justify-end gap-2">
						<Button
							type="button"
							variant="outline"
							disabled={isPending}
							onClick={() => showPreview(null)}
						>
							Tilbake
						</Button>
						<Button
							type="button"
							disabled={isPending || preview.recipients === 0}
							onClick={() => void onSend()}
						>
							Send til {preview.recipients} påmeldte
						</Button>
					</div>
				</>
			) : (
				<>
					<Heading id={headingId} size="lg">
						Påminnelsesmail
					</Heading>
					<Field>
						<FieldLabel>Viktig info</FieldLabel>
						<FieldDescription>
							Det du skriver her havner i mailen til studentene og i en info-boks på arrangementet
							på ifinavet.no.
						</FieldDescription>
						<div
							className={cn(
								"overflow-clip rounded-md border",
								isInfoOversized && "border-destructive",
							)}
						>
							<EditorMenu editor={editor} />
							<EditorContent editor={editor} />
						</div>
						<CharacterCount
							id="event-reminder-info-count"
							length={infoText.length}
							max={REMINDER_INFO_MAX_LENGTH}
						/>
					</Field>
					<div className="flex flex-wrap justify-end gap-2">
						<Button type="button" variant="outline" disabled={isPending} onClick={onClose}>
							Avbryt
						</Button>
						<Button
							type="button"
							variant={isSent ? "default" : "outline"}
							disabled={isPending || isInfoOversized || infoText.trim() === savedInfo}
							onClick={() => void onSave()}
						>
							Lagre
						</Button>
						{isSent ? null : (
							<Button
								type="button"
								disabled={isPending || isInfoOversized}
								onClick={() => void onReview()}
							>
								Se over og send
							</Button>
						)}
					</div>
				</>
			)}
		</Box>
	);
}
