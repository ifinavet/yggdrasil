"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { DECLINE_REASON_LABELS, DECLINE_REASONS } from "@workspace/shared/semester/labels";
import { Button } from "@workspace/ui/components/button";
import { largeControl } from "@workspace/ui/components/input";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { useMutation } from "convex/react";
import { CompanyForm, ServerError, useCompanySubmit } from "@/components/company-form";
import { BusyLabel } from "@/components/form-buttons";
import { COMPANY_OFFER_COPY } from "@/lib/company-offer-copy";
import { formatOfferSemesterName, formatSentenceDay } from "@/lib/company-offer-format";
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
	const semester = formatOfferSemesterName(offer, { inSentence: true });

	const { serverError, onSubmit } = useCompanySubmit(
		(value: { comment: string; reason: string }) => {
			const comment = value.comment.trim();
			return decline({
				token,
				...(comment ? { comment } : {}),
				...(isDeclineReason(value.reason) ? { reason: value.reason } : {}),
			});
		},
	);

	const form = useForm({
		defaultValues: { comment: "", reason: "" },
		validators: { onSubmit: declineOfferSchema },
		onSubmit,
	});

	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);

	return (
		<CompanyForm submit={form.handleSubmit}>
			<StepHeader title={COPY.title} onBack={onBack}>
				{COPY.withdraws(semester)}
				{offer.state === "pending" ? (
					<>
						{COPY.releaseNoticePrefix} <b>{formatSentenceDay(offer.date)}</b>{" "}
						{COPY.releaseNoticeSuffix}
					</>
				) : (
					"."
				)}{" "}
				{COPY.welcomeBack}
			</StepHeader>

			<form.Field name="reason">
				{(field) => (
					<div className="mt-[22px]">
						<label htmlFor="decline-reason" className="mb-2.5 block text-base font-semibold">
							{COPY.reasonLabel}{" "}
							<span className="text-caption font-normal text-muted-foreground">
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

			<ServerError message={serverError} className="mt-4" />

			<div className="mt-5 grid gap-2.5">
				<Button
					type="submit"
					disabled={isSubmitting}
					variant="outline"
					size="xl"
					className="w-full border-destructive/45 bg-card text-destructive"
				>
					<BusyLabel isBusy={isSubmitting} idle={COPY.send} busyText={COMPANY_OFFER_COPY.busy} />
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
		</CompanyForm>
	);
}
