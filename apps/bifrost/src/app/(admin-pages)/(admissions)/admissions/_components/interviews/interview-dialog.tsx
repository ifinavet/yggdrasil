"use client";
import { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import { formatOsloDate, osloDateTimeToEpoch } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog";
import { Field, FieldLabel } from "@workspace/ui/components/field";
import { useAppForm } from "@workspace/ui/components/form";
import { Callout } from "@workspace/ui/components/products/callout";
import { SearchSelect } from "@workspace/ui/components/search-select";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import { useState } from "react";
import { MailReview, type Review } from "../mail-review";
import type { Candidate } from "../model";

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
	const form = useAppForm({
		defaultValues: {
			start: preset ? formatOsloDate(preset.startAt, "yyyy-MM-dd'T'HH:mm") : "",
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
			<DialogContent aria-describedby={undefined} className="max-h-[90dvh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle>{existing ? "Flytt intervju" : "Sett intervjutid"}</DialogTitle>
				</DialogHeader>
				<p className="font-medium">{candidate.name}</p>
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
					<form.AppField name="start">
						{(field) => (
							<field.Input
								label="Tidspunkt"
								id="interview-time"
								type="datetime-local"
								required
								min={formatOsloDate(period.interviewStartAt, "yyyy-MM-dd'T'HH:mm")}
								max={formatOsloDate(period.interviewEndAt, "yyyy-MM-dd'T'HH:mm")}
							/>
						)}
					</form.AppField>
					<form.AppField name="room">
						{(field) => <field.Input label="Rom" id="interview-room" required />}
					</form.AppField>
					<form.Field name="interviewerIds">
						{(field) => (
							<Field>
								<FieldLabel id="manual-interviewers-label">To intervjuere</FieldLabel>
								<SearchSelect
									multiple
									max={2}
									aria-labelledby="manual-interviewers-label"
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
							</Field>
						)}
					</form.Field>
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
					<form.Subscribe
						selector={(state) => ({
							submitting: state.isSubmitting,
							count: state.values.interviewerIds.length,
						})}
					>
						{({ submitting, count }) => (
							<Button type="submit" disabled={submitting || count !== 2}>
								{existing ? "Flytt intervju" : "Lagre intervjutid"}
							</Button>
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
