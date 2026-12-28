"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { DECLINE_REASON_LABELS, DECLINE_REASONS } from "@workspace/shared/semester/labels";
import { Button } from "@workspace/ui/components/button";
import { largeControl } from "@workspace/ui/components/input";
import { Note } from "@workspace/ui/components/note";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { useMutation } from "convex/react";
import { useState } from "react";
import { BusyLabel } from "@/components/form-buttons";
import { companyErrorMessage } from "@/lib/company-error-message";
import { COMPANY_OFFER_COPY } from "@/lib/company-offer-copy";
import { dayInSentence, offerSemesterName } from "@/lib/company-offer-format";
import { declineOfferSchema } from "@/lib/schema/company-offer-schema";
import type { KnownOffer } from "./company-offer";
import { CommentField, StepHeader } from "./offer-parts";

const COPY = COMPANY_OFFER_COPY.decline;

function isDeclineReason(value: string): value is (typeof DECLINE_REASONS)[number] {
	return (DECLINE_REASONS as readonly string[]).includes(value);
}

export function DeclineOfferForm({
	token,
	offer,
	onBack,
}: Readonly<{ token: string; offer: KnownOffer; onBack: () => void }>) {
	const decline = useMutation(api.semesterPlanning.offers.mutations.decline);
	const [serverError, setServerError] = useState<string>();
	const semester = offerSemesterName(offer, { inSentence: true });

	const form = useForm({
		defaultValues: { comment: "", reason: "" },
		validators: { onSubmit: declineOfferSchema },
		onSubmit: async ({ value }) => {
			setServerError(undefined);
			const comment = value.comment.trim();
			try {
				await decline({
					token,
					...(comment ? { comment } : {}),
					...(isDeclineReason(value.reason) ? { reason: value.reason } : {}),
				});
			} catch (error) {
				setServerError(companyErrorMessage(error));
			}
		},
	});

	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);

	return (
		<form
			noValidate
			onSubmit={(event) => {
				event.preventDefault();
				void form.handleSubmit();
			}}
		>
			<StepHeader title={COPY.title} onBack={onBack}>
				{COPY.withdraws(semester)}
				{offer.state === "pending" ? (
					<>
						{COPY.freesDay} <b>{dayInSentence(offer.date)}</b> {COPY.freesDayEnd}
					</>
				) : (
					"."
				)}{" "}
				{COPY.welcomeBack}
			</StepHeader>

			<form.Field name="reason">
				{(field) => (
					<div className="mt-[22px]">
						<label
							htmlFor="decline-reason"
							className="mb-2.5 block text-[15px] leading-[1.35] font-semibold"
						>
							{COPY.reasonLabel}{" "}
							<span className="text-[13px] font-normal text-muted-foreground">
								{COMPANY_OFFER_COPY.optional}
							</span>
						</label>
						<OptionSelect
							id="decline-reason"
							value={field.state.value as (typeof DECLINE_REASONS)[number] | ""}
							clearLabel={COPY.reasonPlaceholder}
							onClear={() => field.handleChange("")}
							onChange={field.handleChange}
							options={DECLINE_REASONS}
							optionLabel={(reason) => DECLINE_REASON_LABELS[reason]}
							className={largeControl}
						/>
					</div>
				)}
			</form.Field>

			<form.Field name="comment">
				{(field) => <CommentField field={field} id="decline-comment" label={COPY.commentLabel} />}
			</form.Field>

			{serverError && (
				<Note tone="bad" role="alert" className="mt-4">
					{serverError}
				</Note>
			)}

			<div className="mt-5 grid gap-2.5">
				<Button
					type="submit"
					disabled={isSubmitting}
					variant="outline"
					size="xl"
					className="w-full border-destructive/45 bg-card text-destructive"
				>
					<BusyLabel busy={isSubmitting} idle={COPY.send} busyText={COMPANY_OFFER_COPY.busy} />
				</Button>
				<Button
					type="button"
					disabled={isSubmitting}
					onClick={onBack}
					variant="outline"
					size="xl"
					className="w-full bg-card text-primary"
				>
					{COMPANY_OFFER_COPY.back}
				</Button>
			</div>
		</form>
	);
}
