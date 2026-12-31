"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { buildEmptyFeedbackAnswers } from "@workspace/shared/feedback";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { FieldError } from "@workspace/ui/components/field";
import { Heading } from "@workspace/ui/components/title";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useRef, useState } from "react";
import { feedbackCopy } from "@/lib/feedback/copy";
import { buildFeedbackValidator, countFeedbackProgress } from "@/lib/feedback/form";
import { FeedbackQuestion } from "./feedback-question";

type OpenFeedback = Extract<
	FunctionReturnType<typeof api.feedback.responses.actions.resolveFeedbackToken>,
	{ status: "open" }
>;
type Submission = FunctionReturnType<
	typeof api.feedback.responses.mutations.submitFeedbackResponse
>;
export type FeedbackCredential = { token: string } | { inviteId: string };
export function TokenFeedbackForm({
	credential,
	feedback,
	onComplete,
}: Readonly<{
	credential: FeedbackCredential;
	feedback: OpenFeedback;
	onComplete: (result: Exclude<Submission, { status: "validation-error" }>) => void;
}>) {
	const submitTokenFeedback = useMutation(api.feedback.responses.mutations.submitFeedbackResponse);
	const submitOwnFeedback = useMutation(api.feedback.responses.mutations.submitOwnFeedbackResponse);
	const [submitError, setSubmitError] = useState<string>();
	const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
	const formElement = useRef<HTMLFormElement>(null);
	const fields = feedback.form.fields;
	const form = useForm({
		defaultValues: buildEmptyFeedbackAnswers(fields),
		validators: { onSubmit: buildFeedbackValidator(fields) },
		onSubmit: async ({ value }) => {
			setSubmitError(undefined);
			setServerErrors({});
			try {
				const result =
					"token" in credential
						? await submitTokenFeedback({ ...credential, answers: value })
						: await submitOwnFeedback({ ...credential, answers: value });
				if (result.status === "validation-error") {
					setServerErrors(result.errors);
					setSubmitError(feedbackCopy.validationError);
					return;
				}
				onComplete(result);
			} catch {
				setSubmitError(feedbackCopy.submitError);
			}
		},
	});
	const values = useSelector(form.store, (state) => state.values);
	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);
	const progress = countFeedbackProgress(fields, values);
	const submitForm = async () => {
		await form.handleSubmit();
		formElement.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	};
	return (
		<div className="mx-auto w-full max-w-3xl">
			<Heading as="h1" size="xl" className="mb-1.5 text-primary">
				{feedback.event.title}
			</Heading>
			<p className="mb-3 text-sm text-muted-foreground">
				{formatOsloDate(feedback.event.eventStart, DATE_PATTERNS.weekdayDate)}
			</p>
			<p className="mb-4 text-sm">{feedbackCopy.introduction}</p>
			<form
				ref={formElement}
				noValidate
				onSubmit={(event) => {
					event.preventDefault();
					void submitForm();
				}}
			>
				<output
					className="sticky top-0 z-4 block bg-background py-3 text-sm text-muted-foreground"
					aria-live="polite"
				>
					{progress.answered} av {progress.total} obligatoriske spørsmål besvart
				</output>
				<fieldset disabled={isSubmitting} className="min-w-0 pb-8">
					{fields.map((question, index) => (
						<form.Field key={question.key} name={question.key}>
							{(field) => (
								<>
									<FeedbackQuestion field={field} question={question} number={index + 1} />
									{serverErrors[question.key] && (
										<FieldError>{serverErrors[question.key]}</FieldError>
									)}
								</>
							)}
						</form.Field>
					))}
				</fieldset>
				{submitError && (
					<p role="alert" className="mb-3 text-sm text-destructive">
						{submitError}
					</p>
				)}
				<div className="sticky bottom-0 border-t bg-background py-3">
					<Button type="submit" disabled={isSubmitting} size="xl" className="w-full">
						{isSubmitting ? feedbackCopy.submitting : feedbackCopy.submit}
					</Button>
				</div>
			</form>
		</div>
	);
}
