"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { MAX_ASSISTANT_REPORT_LENGTH } from "@workspace/shared/constants";
import { assistantReportSchema } from "@workspace/shared/validation";
import { Button } from "@workspace/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@workspace/ui/components/dialog";
import { FieldError } from "@workspace/ui/components/field";
import { TextareaField } from "@workspace/ui/components/form-fields";
import { Note } from "@workspace/ui/components/note";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import { FlagIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { z } from "zod";

const defaultValues: z.input<typeof assistantReportSchema> = { comment: "" };

type TurnProps = Readonly<{ turnId: Id<"assistantTurns"> }>;

export function ReportDialog({ turnId }: TurnProps) {
	const submit = useMutation(api.assistant.reports.submit);
	const [isOpen, setIsOpen] = useState(false);
	const { error, run, clearError } = useAsyncAction();
	const form = useForm({
		defaultValues,
		validators: { onSubmit: assistantReportSchema },
		onSubmit: async ({ value: { comment } }) => {
			await run(
				() => submit({ turnId, comment }),
				() => setIsOpen(false),
				"Fikk ikke sendt meldingen. Prøv igjen.",
			);
		},
	});

	return (
		<Dialog
			open={isOpen}
			onOpenChange={(isOpening) => {
				clearError();
				setIsOpen(isOpening);
			}}
		>
			<DialogTrigger asChild>
				<Button variant="ghost" size="sm" className="text-muted-foreground">
					<FlagIcon />
					Meld feil
				</Button>
			</DialogTrigger>
			<DialogContent closeLabel="Lukk" className="ph-no-capture max-h-[85dvh] overflow-y-auto">
				<form
					noValidate
					className="grid min-w-0 gap-4"
					onSubmit={(event) => {
						event.preventDefault();
						event.stopPropagation();
						void form.handleSubmit();
					}}
				>
					<DialogHeader>
						<DialogTitle>Meld feil i svaret</DialogTitle>
						<DialogDescription>
							Administratorene i Bifrost får se spørsmålet ditt og dette svaret med kilder, også
							navn som står i teksten. Listen viser ikke hvem som meldte fra, men de kan skjønne det
							av teksten, for eksempel når du har spurt om dine egne oppgaver. Resten av samtalen
							får de ikke se.
						</DialogDescription>
					</DialogHeader>
					<form.Field name="comment">
						{(field) => (
							<TextareaField
								field={field}
								label="Hva er feil? (valgfritt)"
								description="Administratorene ser også det du skriver her."
								rows={3}
								maxLength={MAX_ASSISTANT_REPORT_LENGTH}
							/>
						)}
					</form.Field>
					{error && <FieldError>{error}</FieldError>}
					<DialogFooter>
						<DialogClose asChild>
							<Button variant="outline">Avbryt</Button>
						</DialogClose>
						<form.Subscribe selector={({ isSubmitting }) => isSubmitting}>
							{(isSubmitting) => (
								<Button type="submit" disabled={isSubmitting}>
									Send
								</Button>
							)}
						</form.Subscribe>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export function ReportReceipt({ turnId }: TurnProps) {
	const withdraw = useMutation(api.assistant.reports.withdraw);
	const { pending, run } = useAsyncAction(toast.error);
	return (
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
	);
}
