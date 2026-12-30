"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { MAX_ASSISTANT_REPORT_LENGTH } from "@workspace/shared/constants";
import { assistantReportSchema } from "@workspace/shared/validation";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { FieldError } from "@workspace/ui/components/field";
import { Fold } from "@workspace/ui/components/fold";
import { TextareaField } from "@workspace/ui/components/form-fields";
import { MessageScrollerItem, useMessageScroller } from "@workspace/ui/components/message-scroller";
import { Note } from "@workspace/ui/components/note";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import { FlagIcon } from "lucide-react";
import { type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { z } from "zod";

const defaultValues: z.input<typeof assistantReportSchema> = { comment: "" };

type TurnProps = Readonly<{ turnId: Id<"assistantTurns"> }>;

const hasLostFocus = () => document.activeElement === document.body;

function useReportForm({ turnId, onSent }: TurnProps & Readonly<{ onSent: () => void }>) {
	const submit = useMutation(api.assistant.reports.submit);
	const { error, run, clearError } = useAsyncAction();
	const form = useForm({
		defaultValues,
		validators: { onSubmit: assistantReportSchema },
		onSubmit: async ({ value: { comment }, formApi }) => {
			await run(
				() => submit({ turnId, comment }),
				() => {
					formApi.reset();
					onSent();
				},
				"Fikk ikke sendt meldingen. Prøv igjen.",
			);
		},
	});
	return { form, error, clearError };
}

function ReportForm({
	form,
	error,
	onClose,
}: Readonly<{
	form: ReturnType<typeof useReportForm>["form"];
	error: string;
	onClose: () => void;
}>) {
	const { scrollToMessage } = useMessageScroller();
	const itemId = useId();
	const summaryId = useId();
	const formElement = useRef<HTMLFormElement>(null);
	const comment = useRef<HTMLTextAreaElement>(null);

	useEffect(() => {
		comment.current?.focus({ preventScroll: true });
		scrollToMessage(itemId, { align: "nearest" });
	}, [itemId, scrollToMessage]);

	useEffect(() => {
		if (!error) return;
		if (hasLostFocus()) comment.current?.focus({ preventScroll: true });
		scrollToMessage(itemId, { align: "nearest" });
	}, [error, itemId, scrollToMessage]);

	useEffect(() => {
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || !formElement.current?.contains(event.target as Node)) return;
			event.preventDefault();
			onClose();
		};
		window.addEventListener("keydown", closeOnEscape, true);
		return () => window.removeEventListener("keydown", closeOnEscape, true);
	}, [onClose]);

	return (
		<MessageScrollerItem messageId={itemId} className="mt-2 ml-2 min-w-0 basis-full">
			<Box
				as="form"
				ref={formElement}
				noValidate
				aria-label="Meld feil i svaret"
				aria-describedby={summaryId}
				className="grid grid-cols-1 gap-3 p-3"
				onSubmit={(event) => {
					event.preventDefault();
					void form.handleSubmit();
				}}
			>
				<Fold
					variant="inline"
					title={
						<span id={summaryId}>
							Administratorene i Bifrost får se spørsmålet og svaret, og kan skjønne hvem du er.
						</span>
					}
				>
					<p className="pt-1">
						Administratorene i Bifrost får se spørsmålet ditt og dette svaret med kilder, også navn
						som står i teksten. Listen viser ikke hvem som meldte fra, men de kan skjønne det av
						teksten, for eksempel når du har spurt om dine egne oppgaver. Resten av samtalen får de
						ikke se.
					</p>
				</Fold>
				<form.Field name="comment">
					{(field) => (
						<TextareaField
							ref={comment}
							field={field}
							label="Hva er feil? (valgfritt)"
							description="Administratorene ser også det du skriver her."
							rows={3}
							maxLength={MAX_ASSISTANT_REPORT_LENGTH}
						/>
					)}
				</form.Field>
				{error && <FieldError>{error}</FieldError>}
				<div className="flex flex-wrap justify-end gap-2">
					<Button type="button" variant="outline" size="sm" onClick={onClose}>
						Avbryt
					</Button>
					<form.Subscribe selector={({ isSubmitting }) => isSubmitting}>
						{(isSubmitting) => (
							<Button type="submit" size="sm" disabled={isSubmitting}>
								Send
							</Button>
						)}
					</form.Subscribe>
				</div>
			</Box>
		</MessageScrollerItem>
	);
}

export function AnswerReport({
	turnId,
	isReported,
}: TurnProps & Readonly<{ isReported: boolean }>) {
	const [isOpen, setIsOpen] = useState(false);
	const { form, error, clearError } = useReportForm({ turnId, onSent: () => setIsOpen(false) });
	const openButton = useRef<HTMLButtonElement>(null);
	const receipt = useRef<HTMLDivElement>(null);
	const isReceiptShown = useRef(isReported);

	useLayoutEffect(() => {
		if (isReceiptShown.current === isReported) return;
		isReceiptShown.current = isReported;
		if (hasLostFocus()) (isReported ? receipt : openButton).current?.focus({ preventScroll: true });
	}, [isReported]);

	if (isReported) return <ReportReceipt turnId={turnId} ref={receipt} />;
	return (
		<>
			<Button
				ref={openButton}
				variant="ghost"
				size="sm"
				className="text-muted-foreground"
				aria-expanded={isOpen}
				onClick={() => {
					clearError();
					setIsOpen(!isOpen);
				}}
			>
				<FlagIcon />
				Meld feil
			</Button>
			{isOpen && (
				<ReportForm
					form={form}
					error={error}
					onClose={() => {
						setIsOpen(false);
						openButton.current?.focus();
					}}
				/>
			)}
		</>
	);
}

function ReportReceipt({
	turnId,
	ref,
}: TurnProps & Readonly<{ ref: RefObject<HTMLDivElement | null> }>) {
	const withdraw = useMutation(api.assistant.reports.withdraw);
	const { pending, run } = useAsyncAction(toast.error);
	return (
		<div
			ref={ref}
			tabIndex={-1}
			className="mt-2 ml-2 min-w-0 basis-full rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
		>
			<Note
				tone="neutral"
				role="status"
				action={
					<Button
						variant="outline"
						size="sm"
						disabled={pending}
						onClick={() =>
							void run(
								() => withdraw({ turnId }),
								undefined,
								"Fikk ikke trukket tilbake meldingen. Prøv igjen.",
							)
						}
					>
						Trekk tilbake
					</Button>
				}
			>
				Du har meldt feil i dette svaret.
			</Note>
		</div>
	);
}
