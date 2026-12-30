"use client";

import { EditorContent } from "@tiptap/react";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { REMINDER_INFO_MAX_LENGTH } from "@workspace/shared/events/reminder";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { CharacterCount } from "@workspace/ui/components/character-count";
import { Field, FieldDescription, FieldLabel } from "@workspace/ui/components/field";
import { Note } from "@workspace/ui/components/note";
import { Heading } from "@workspace/ui/components/title";
import { useInlineRegion } from "@workspace/ui/hooks/use-inline-region";
import { cn } from "@workspace/ui/lib/utils";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useId, useState } from "react";
import { toast } from "sonner";
import { EditorMenu } from "@/components/common/forms/markdown-editor/markdown-editor";
import { useContentEditor } from "@/components/common/forms/markdown-editor/use-content-editor";

type Preview = { subject: string; html: string; recipients: number };

type Reminder = NonNullable<
	FunctionReturnType<typeof api.events.reminders.queries.getEventReminders>
>;

function formatReminderStatus({ approvedAt, approvedBy, delivered }: Reminder) {
	if (approvedAt === null) return "Påminnelsesmailen er klar til å sendes.";
	if (!delivered) return "Påminnelsen er på vei ut.";
	const approverSuffix = approvedBy ? ` av ${approvedBy}` : "";
	return `Påminnelsen ble sendt ${formatOsloDate(approvedAt, DATE_PATTERNS.dateTime)}${approverSuffix}.`;
}

export function EventReminderBanner({ eventId }: Readonly<{ eventId: Id<"events"> }>) {
	const reminder = useQuery(api.events.reminders.queries.getEventReminders, { eventId });
	const retry = useMutation(api.events.reminders.mutations.retryEventReminder);
	const [open, setOpen] = useState(false);
	const [retrying, setRetrying] = useState(false);
	if (!reminder || (!reminder.sendable && reminder.approvedAt === null)) return null;
	const sent = reminder.approvedAt !== null;

	const onRetry = async () => {
		setRetrying(true);
		try {
			await retry({ eventId });
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke sende påminnelsen. Prøv igjen."));
		} finally {
			setRetrying(false);
		}
	};

	return (
		<>
			<Note
				tone={reminder.delivered ? "ok" : "warn"}
				role="status"
				className="max-w-3xl"
				action={
					<>
						{sent && !reminder.delivered && reminder.sendable ? (
							<Button type="button" size="sm" disabled={retrying} onClick={() => void onRetry()}>
								Prøv igjen
							</Button>
						) : null}
						<Button
							type="button"
							size="sm"
							variant={sent ? "outline" : "default"}
							aria-expanded={open}
							onClick={() => setOpen(!open)}
						>
							{sent ? "Endre informasjonen" : "Send påminnelsen"}
						</Button>
					</>
				}
			>
				{formatReminderStatus(reminder)}
			</Note>
			{open && (
				<ReminderBox
					eventId={eventId}
					savedInfo={reminder.info}
					sent={sent}
					onClose={() => setOpen(false)}
				/>
			)}
		</>
	);
}

function ReminderBox({
	eventId,
	savedInfo,
	sent,
	onClose,
}: Readonly<{
	eventId: Id<"events">;
	savedInfo: string;
	sent: boolean;
	onClose: () => void;
}>) {
	const box = useInlineRegion<HTMLElement>(onClose);
	const headingId = useId();
	const [info, setInfo] = useState(savedInfo);
	const editor = useContentEditor({
		placeholder: "",
		initialContent: savedInfo,
		onContentChange: setInfo,
		markdown: true,
	});
	const [busy, setBusy] = useState(false);
	const [preview, setPreview] = useState<Preview | null>(null);
	const saveInfo = useMutation(api.events.reminders.mutations.saveReminderInfo);
	const approve = useMutation(api.events.reminders.mutations.approveEventReminder);
	const loadPreview = useAction(api.events.reminders.emails.previewEventReminder);
	const showPreview = (next: Preview | null) => {
		setPreview(next);
		box.current?.focus();
	};
	const isInfoOversized = info.length > REMINDER_INFO_MAX_LENGTH;

	const run = async (task: () => Promise<void>, failure: string) => {
		setBusy(true);
		try {
			await task();
		} catch (error) {
			toast.error(getConvexErrorMessage(error, failure));
		} finally {
			setBusy(false);
		}
	};

	const onSave = () =>
		run(async () => {
			await saveInfo({ eventId, text: info });
			toast.success("Informasjonen er lagret.");
			onClose();
		}, "Kunne ikke lagre informasjonen. Prøv igjen.");

	const onReview = () =>
		run(async () => {
			const result = await loadPreview({ eventId, info });
			if (result) showPreview(result);
			else toast.error("Påminnelsen kan ikke sendes for dette arrangementet.");
		}, "Kunne ikke lage forhåndsvisning. Prøv igjen.");

	const onSend = () =>
		run(async () => {
			await approve({ eventId, text: info });
			toast.success("Påminnelsen sendes nå.");
			onClose();
		}, "Kunne ikke sende påminnelsen. Prøv igjen.");

	return (
		<Box
			as="section"
			ref={box}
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
							disabled={busy}
							onClick={() => showPreview(null)}
						>
							Tilbake
						</Button>
						<Button
							type="button"
							disabled={busy || preview.recipients === 0}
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
							length={info.length}
							max={REMINDER_INFO_MAX_LENGTH}
						/>
					</Field>
					<div className="flex flex-wrap justify-end gap-2">
						<Button type="button" variant="outline" disabled={busy} onClick={onClose}>
							Avbryt
						</Button>
						<Button
							type="button"
							variant={sent ? "default" : "outline"}
							disabled={busy || isInfoOversized || info.trim() === savedInfo}
							onClick={() => void onSave()}
						>
							Lagre
						</Button>
						{sent ? null : (
							<Button
								type="button"
								disabled={busy || isInfoOversized}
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
