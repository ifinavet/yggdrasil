"use client";
import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import {
	coversWindow,
	DATE_PATTERNS,
	formatOsloDate,
	localWindow,
	osloDateTimeToEpoch,
} from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog";
import { LabeledField, TextField } from "@workspace/ui/components/form-fields";
import { Callout } from "@workspace/ui/components/products/callout";
import { SearchSelect } from "@workspace/ui/components/search-select";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import { useState } from "react";
import { MailReview, type Review } from "../mail-review";
import type { Candidate } from "../model";
import { Availability } from "./availability";

export function InterviewDialog({
	period,
	candidate,
	people,
	initial,
	existing,
	onClose,
}: Readonly<{
	period: Doc<"admissionPeriods">;
	candidate: Candidate;
	people: { id: Id<"users">; name: string; image: string }[];
	initial?: { startAt: number; room: string; interviewerIds: Id<"users">[] };
	existing?: Doc<"admissionInterviews">;
	onClose: () => void;
}>) {
	const [review, setReview] = useState<Review>();
	const preset = existing ?? initial;
	const published = existing?.publishedAt !== undefined;
	const schedule = useMutation(api.admissions.mutations.scheduleInterview);
	const { error, run } = useAsyncAction();
	function needsConfirmation(start: string) {
		if (candidate.interviewStatus === "cancelled" || !candidate.availability.length) return true;
		if (!start) return false;
		const [date, time] = start.split("T");
		try {
			const slot = localWindow(
				osloDateTimeToEpoch(date ?? "", time ?? ""),
				period.duration,
				period.timezone,
			);
			return !coversWindow(candidate.availability, slot);
		} catch {
			return true;
		}
	}
	const form = useForm({
		defaultValues: {
			start: preset ? formatOsloDate(preset.startAt, DATE_PATTERNS.inputDateTime) : "",
			room: preset?.room ?? period.room,
			interviewerIds: preset ? [...preset.interviewerIds] : ([] as Id<"users">[]),
			confirmed: false,
		},
		onSubmit: ({ value }) => {
			const [day, time] = value.start.split("T");
			let startAt: number;
			try {
				startAt = osloDateTimeToEpoch(day ?? "", time ?? "");
			} catch (error) {
				return run(() => Promise.reject(error), undefined, "Velg et gyldig tidspunkt.");
			}
			const submit = () =>
				run(
					() =>
						schedule({
							applicationId: candidate._id,
							expectedRevision: candidate.revision,
							startAt,
							room: value.room,
							interviewerIds: value.interviewerIds,
							expectedPeriodRevision: period.revision,
							candidateConfirmedOutsideForm: value.confirmed,
							confirmPublishedReschedule: published,
						}),
					onClose,
					"Kunne ikke lagre intervjutiden.",
				);
			if (!published) return submit();
			const room = value.room.trim();
			const roomOnly = existing?.startAt === startAt && existing.room !== room;
			setReview({
				title: "Sende endringen?",
				label: "Lagre og send",
				description:
					"Intervjuet er publisert. Endringen oppdaterer kalenderen og varsler kandidaten.",
				submit,
				room,
				startAt,
				candidates: [candidate],
				kind: roomOnly ? "room" : "move",
			});
		},
	});
	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			<DialogContent
				closeLabel="Lukk"
				aria-describedby={undefined}
				className="max-h-[90dvh] overflow-y-auto"
			>
				<DialogHeader>
					<DialogTitle>{existing ? "Flytt intervju" : "Sett intervjutid"}</DialogTitle>
				</DialogHeader>
				<p className="font-medium">{candidate.name}</p>
				<Availability candidate={candidate} />
				{!published && (
					<Callout>
						Intervjuet lagres som utkast. Velg «Godkjenn forslag» i kalenderen for å se gjennom og
						sende invitasjonene.
					</Callout>
				)}
				{published && (
					<Callout tone="info">
						Intervjuet er publisert. Kandidaten og intervjuerne får beskjed om den nye tiden.
					</Callout>
				)}
				<form
					className="grid gap-6"
					onSubmit={(event) => {
						event.preventDefault();
						void form.handleSubmit();
					}}
				>
					{error && (
						<div role="alert">
							<Callout tone="danger">{error}</Callout>
						</div>
					)}
					<form.Field
						name="start"
						listeners={{ onChange: () => form.setFieldValue("confirmed", false) }}
					>
						{(field) => (
							<TextField
								field={field}
								label="Tidspunkt"
								id="interview-time"
								type="datetime-local"
								required
								min={formatOsloDate(period.interviewStartAt, DATE_PATTERNS.inputDateTime)}
								max={formatOsloDate(period.interviewEndAt, DATE_PATTERNS.inputDateTime)}
							/>
						)}
					</form.Field>
					<form.Field name="room">
						{(field) => <TextField field={field} label="Rom" id="interview-room" required />}
					</form.Field>
					<form.Field name="interviewerIds">
						{(field) => (
							<LabeledField field={field} label="To intervjuere">
								{(control) => (
									<SearchSelect
										{...control}
										multiple
										max={2}
										items={people.map((person) => ({
											id: person.id,
											label: person.name,
											image: person.image,
										}))}
										value={field.state.value}
										onChange={(ids) => field.handleChange(ids as Id<"users">[])}
										placeholder="Velg to intervjuere"
										searchPlaceholder="Søk etter intervjuer"
									/>
								)}
							</LabeledField>
						)}
					</form.Field>
					<form.Subscribe selector={(state) => needsConfirmation(state.values.start)}>
						{(required) =>
							required && (
								<>
									<p className="text-sm font-medium">
										Avtal tiden med søkeren før du lagrer. Tiden er utenfor oppgitt tilgjengelighet
										eller intervjuet er avlyst.
									</p>
									<form.Field name="confirmed">
										{(field) => (
											<label htmlFor="manual-confirmed" className="flex items-start gap-3 text-sm">
												<Checkbox
													id="manual-confirmed"
													checked={field.state.value}
													onCheckedChange={(checked) => field.handleChange(checked === true)}
												/>
												<span>Søkeren har bekreftet denne tiden utenfor skjemaet</span>
											</label>
										)}
									</form.Field>
								</>
							)
						}
					</form.Subscribe>
					<form.Subscribe
						selector={(state) => ({
							submitting: state.isSubmitting,
							ready:
								state.values.interviewerIds.length === 2 &&
								!!state.values.start &&
								!!state.values.room.trim() &&
								(state.values.confirmed || !needsConfirmation(state.values.start)),
						})}
					>
						{({ submitting, ready }) => (
							<ActionButton
								hint={
									published
										? "Se gjennom endringen og e-posten før utsending."
										: "Lagre i kalenderen som utkast. Ingen invitasjoner sendes."
								}
								type="submit"
								disabled={submitting || !ready}
							>
								{existing ? "Flytt intervju" : "Lagre intervjutid"}
							</ActionButton>
						)}
					</form.Subscribe>
				</form>
				{review && (
					<MailReview review={review} onClose={() => setReview(undefined)} error={error} />
				)}
			</DialogContent>
		</Dialog>
	);
}
