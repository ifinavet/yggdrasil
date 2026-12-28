"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { Button } from "@workspace/ui/components/button";
import { Note } from "@workspace/ui/components/note";
import { useMutation } from "convex/react";
import { useState } from "react";
import { BusyLabel } from "@/components/form-buttons";
import { CheckboxLine, linkClass } from "@/components/form-controls";
import { fieldErrorText } from "@/components/input-cards/question-block";
import { companyErrorMessage } from "@/lib/company-error-message";
import { COMPANY_OFFER_COPY } from "@/lib/company-offer-copy";
import { offerSemesterName } from "@/lib/company-offer-format";
import { acceptOfferSchema } from "@/lib/schema/company-offer-schema";
import type { KnownOffer } from "./company-offer";
import { OFFER_TITLE_CLASS, OfferDayCard, OfferFacts } from "./offer-parts";

const COPY = COMPANY_OFFER_COPY.offer;

export function AcceptOfferForm({
	token,
	offer,
	onAskForNewDate,
	onDecline,
}: Readonly<{
	token: string;
	offer: KnownOffer;
	onAskForNewDate: () => void;
	onDecline: () => void;
}>) {
	const accept = useMutation(api.semesterPlanning.offers.mutations.accept);
	const [serverError, setServerError] = useState<string>();

	const form = useForm({
		defaultValues: { acceptTerms: false },
		validators: { onSubmit: acceptOfferSchema },
		onSubmit: async ({ value }) => {
			setServerError(undefined);
			try {
				await accept({ token, acceptTerms: value.acceptTerms });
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
			<h1 className={`${OFFER_TITLE_CLASS} mt-[22px]`}>{COPY.title(offer.companyName)}</h1>
			<p className="m-0 mt-[5px] text-[13.5px] text-muted-foreground">{offerSemesterName(offer)}</p>

			<OfferDayCard date={offer.date} note={COPY.held} />
			<p className="m-0 mt-2.5 text-[13.5px] text-muted-foreground">{COPY.confirmSoon}</p>
			<OfferFacts offer={offer} />

			<form.Field name="acceptTerms">
				{(field) => (
					<div className="mt-[18px]">
						<CheckboxLine
							id="accept-terms"
							checked={field.state.value}
							onChange={(checked) => {
								field.handleChange(checked);
								if (checked) setServerError(undefined);
							}}
							error={fieldErrorText(field)}
							errorId="accept-terms-error"
						>
							<label htmlFor="accept-terms" className="cursor-pointer">
								{offer.termsUrl ? (
									<>
										{COPY.termsLabel}{" "}
										<a href={offer.termsUrl} target="_blank" rel="noreferrer" className={linkClass}>
											{COPY.termsLink}
										</a>{" "}
										{COPY.termsLabelEnd}
									</>
								) : (
									COPY.termsLabelPlain
								)}
							</label>
						</CheckboxLine>
					</div>
				)}
			</form.Field>

			{serverError && (
				<Note tone="bad" role="alert" className="mt-4">
					{serverError}
				</Note>
			)}

			<div className="mt-5 grid gap-2.5">
				<Button type="submit" disabled={isSubmitting} size="xl" className="w-full">
					<BusyLabel busy={isSubmitting} idle={COPY.accept} busyText={COPY.accepting} />
				</Button>
				<Button
					type="button"
					disabled={isSubmitting}
					onClick={onAskForNewDate}
					variant="outline"
					size="xl"
					className="w-full bg-card text-primary"
				>
					{COPY.askForNewDate}
				</Button>
				<Button
					type="button"
					disabled={isSubmitting}
					onClick={onDecline}
					variant="link"
					className="mx-auto px-2 text-muted-foreground underline hover:text-foreground"
				>
					{COPY.decline}
				</Button>
			</div>
		</form>
	);
}
