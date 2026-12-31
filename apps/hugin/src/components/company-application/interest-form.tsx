"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import {
	type CompanyInterest,
	companyInterestSchema,
	MAX_COMPANY_NAME_LENGTH,
} from "@workspace/shared/semester/interest";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Note } from "@workspace/ui/components/note";
import { useMutation } from "convex/react";
import { useId, useRef, useState } from "react";
import { CompanyForm, ServerError, useCompanySubmit } from "@/components/company-form";
import { BusyLabel } from "@/components/form-buttons";
import { ErrorLine } from "@/components/form-controls";
import { formatFieldError } from "@/components/input-cards/question-block";
import { COMPANY_APPLICATION_COPY } from "@/lib/company-application-questions";

const COPY = COMPANY_APPLICATION_COPY.closed.interest;

export function InterestForm() {
	const register = useMutation(api.semesterPlanning.interest.mutations.register);
	const [sentEmail, setSentEmail] = useState<string>();
	const honeypot = useRef<HTMLInputElement>(null);
	const id = useId();

	const { serverError, onSubmit } = useCompanySubmit(async (value: CompanyInterest) => {
		const answers = companyInterestSchema.parse(value);
		await register({ ...answers, website: honeypot.current?.value || undefined });
		setSentEmail(answers.email);
	});

	const form = useForm({
		defaultValues: { companyName: "", email: "" } satisfies CompanyInterest,
		validators: { onSubmit: companyInterestSchema },
		onSubmit,
	});
	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);

	if (sentEmail) {
		return (
			<Note className="mt-6" role="status">
				{COPY.sent(sentEmail)}
			</Note>
		);
	}

	return (
		<CompanyForm
			submit={form.handleSubmit}
			className="mt-7 grid gap-3.5 border-t border-border pt-6"
		>
			<div>
				<h2 className="m-0 text-base font-semibold text-foreground">{COPY.title}</h2>
				<p className="m-0 mt-1 text-sm text-muted-foreground">{COPY.lede}</p>
			</div>

			<div aria-hidden className="absolute -left-[10000px] h-px w-px overflow-hidden">
				<label>
					{COPY.honeypot}
					<input
						ref={honeypot}
						name="navet-hp-field"
						type="text"
						tabIndex={-1}
						autoComplete="off"
					/>
				</label>
			</div>

			<form.Field name="companyName">
				{(field) => {
					const error = formatFieldError(field);
					return (
						<div>
							<label htmlFor={`${id}-company`} className="mb-1.5 block text-sm font-semibold">
								{COPY.companyName}
							</label>
							<Input
								id={`${id}-company`}
								inputSize="lg"
								autoComplete="organization"
								maxLength={MAX_COMPANY_NAME_LENGTH}
								value={field.state.value}
								onChange={(event) => field.handleChange(event.target.value)}
								onBlur={field.handleBlur}
								aria-invalid={Boolean(error) || undefined}
								aria-describedby={error ? `${id}-company-error` : undefined}
							/>
							{error && <ErrorLine id={`${id}-company-error`}>{error}</ErrorLine>}
						</div>
					);
				}}
			</form.Field>

			<form.Field name="email">
				{(field) => {
					const error = formatFieldError(field);
					return (
						<div>
							<label htmlFor={`${id}-email`} className="mb-1.5 block text-sm font-semibold">
								{COPY.email}
							</label>
							<Input
								id={`${id}-email`}
								type="email"
								inputMode="email"
								autoComplete="email"
								inputSize="lg"
								value={field.state.value}
								onChange={(event) => field.handleChange(event.target.value)}
								onBlur={field.handleBlur}
								aria-invalid={Boolean(error) || undefined}
								aria-describedby={error ? `${id}-email-error` : undefined}
							/>
							{error && <ErrorLine id={`${id}-email-error`}>{error}</ErrorLine>}
						</div>
					);
				}}
			</form.Field>

			<ServerError message={serverError} />

			<Button type="submit" disabled={isSubmitting} size="xl" className="w-full">
				<BusyLabel isBusy={isSubmitting} idle={COPY.send} busyText={COPY.busy} />
			</Button>
		</CompanyForm>
	);
}
