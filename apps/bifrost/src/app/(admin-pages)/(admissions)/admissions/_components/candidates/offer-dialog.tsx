"use client";
import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { calculateOfferDeadline } from "@workspace/shared/admissions";
import { convertOsloDateTime, DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog";
import { Field, FieldLabel } from "@workspace/ui/components/field";
import { TextField } from "@workspace/ui/components/form-fields";
import { SearchSelect } from "@workspace/ui/components/search-select";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";

import type { Candidate } from "../model";

export function OfferDialog({
	candidate,
	retentionAt,
	onSaved,
	onClose,
}: Readonly<{
	candidate: Candidate;
	retentionAt: number;
	onSaved: () => void;
	onClose: () => void;
}>) {
	const { pending, error, run } = useAsyncAction();
	const setDecision = useMutation(api.admissions.mutations.setDecision);
	const groups = useQuery(api.admissions.queries.availableGroups, {});
	const deadline =
		candidate.offerDeadline && candidate.offerStatus !== "expired"
			? candidate.offerDeadline
			: calculateOfferDeadline(Date.now(), retentionAt);
	const form = useForm({
		defaultValues: {
			deadline: formatOsloDate(deadline, DATE_PATTERNS.inputDateTime),
			group: candidate.reviewedGroupId ?? "",
			email: candidate.reviewedWorkspaceEmail ?? "",
		},
		onSubmit: ({ value }) =>
			run(
				async () => {
					const selected = groups?.find((group) => group._id === value.group);
					if (value.group && !selected)
						throw new ConvexError("Velg en gyldig arbeidsgruppe eller fjern valget.");
					const [date, time] = value.deadline.split("T");
					await setDecision({
						offerDeadline: convertOsloDateTime(date ?? "", time ?? ""),
						applicationId: candidate._id,
						expectedRevision: candidate.revision,
						decision: "accepted",
						reviewedGroupId: selected?._id,
						reviewedWorkspaceEmail: value.email,
					});
				},
				() => {
					onSaved();

					onClose();
				},
				"Kunne ikke lagre tilbudet.",
			),
	});
	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && !pending) onClose();
			}}
		>
			<DialogContent
				closeLabel="Lukk"
				className="max-h-[90dvh] overflow-y-auto"
				aria-describedby="offer-scope"
			>
				<DialogHeader>
					<DialogTitle>Tilbud til {candidate.name}</DialogTitle>
				</DialogHeader>
				<p id="offer-scope">
					Dette tilbudet gjelder bare {candidate.name}. Arbeidsgruppen kan fordeles senere i
					Organisasjon.
				</p>
				<form
					className="grid gap-6"
					onSubmit={(event) => {
						event.preventDefault();
						void form.handleSubmit();
					}}
				>
					{error && (
						<p role="alert" className="text-destructive">
							{error}
						</p>
					)}
					<form.Field name="group">
						{(field) => (
							<Field>
								<FieldLabel htmlFor="offer-group">Arbeidsgruppe (valgfritt)</FieldLabel>
								{candidate.groupId && (
									<p className="text-sm text-muted-foreground">
										Søkerens ønske er {candidate.group}.
									</p>
								)}
								<SearchSelect
									id="offer-group"
									value={field.state.value}
									onChange={(value) => field.handleChange(value ?? "")}
									disabled={!groups?.length}
									placeholder="Fordeles senere"
									clearLabel="Fordeles senere"
									searchPlaceholder="Søk etter arbeidsgruppe"
									items={groups?.map(({ _id, name }) => ({ id: _id, label: name }))}
								/>
							</Field>
						)}
					</form.Field>

					<form.Field name="email">
						{(field) => (
							<TextField
								field={field}
								label="Navet-adresse"
								id="offer-email"
								type="email"
								required
							/>
						)}
					</form.Field>
					<form.Field name="deadline">
						{(field) => (
							<TextField
								field={field}
								label="Svarfrist (norsk tid)"
								id="offer-deadline"
								type="datetime-local"
								max={formatOsloDate(retentionAt, DATE_PATTERNS.inputDateTime)}
								required
							/>
						)}
					</form.Field>
					<p className="text-sm text-muted-foreground">
						Utkastet lagres uten å sende e-post. Velg «Se gjennom og send tilbud» etterpå, eller
						send tilbud og avslag samlet med «Send svar».
					</p>
					<form.Subscribe
						selector={(state) =>
							state.isSubmitting ||
							!state.values.email.trim() ||
							!state.values.deadline ||
							(!!state.values.group && !groups?.some((group) => group._id === state.values.group))
						}
					>
						{(submitting) => (
							<ActionButton
								hint="Lagre tilbudet for denne søkeren uten å sende e-post."
								type="submit"
								disabled={submitting}
							>
								Lagre utkast
							</ActionButton>
						)}
					</form.Subscribe>
				</form>
			</DialogContent>
		</Dialog>
	);
}
