"use client";

import { useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { formatSemesterName } from "@workspace/shared/semester/labels";
import { formatDay, getDayTerm, getOsloDay, isSameSemester } from "@workspace/shared/time";
import { Box } from "@workspace/ui/components/box";
import { Note } from "@workspace/ui/components/note";
import { Heading } from "@workspace/ui/components/title";
import { cn } from "@workspace/ui/lib/utils";
import { useAction, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { CalendarClock } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { FormProgress } from "@/components/form-progress";
import { SubmitDock } from "@/components/submit-dock";
import {
	countAnsweredQuestions,
	createEmptyDraft,
	findDraftErrors,
	findInvalidQuestion,
	REQUIRED_QUESTIONS,
} from "@/lib/company-application";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";
import { clearDraft, createSubmissionId, loadDraft } from "@/lib/company-application-storage";
import type { RegisteredCompany } from "@/lib/company-changes";
import { formatCompanyError, UNEXPECTED_COMPANY_ERROR } from "@/lib/company-error-message";
import { focusQuestion } from "@/lib/focus-question";
import { BillingQuestions } from "./billing-questions";
import { CompanyQuestions } from "./company-questions";
import { DateQuestions } from "./date-questions";
import { EventQuestions } from "./event-questions";
import { PracticalQuestions } from "./practical-questions";
import { useApplicationForm } from "./use-application-form";
import { useDraftAutosave } from "./use-draft-autosave";

export type OpenSemester = FunctionReturnType<
	typeof api.semesterPlanning.semesters.queries.listOpenForApplications
>[number];

export type SentApplication = { email: string; submissionId: string };

export function ApplicationForm({
	semester,
	renderSemesterPicker,
	onSubmitted,
}: Readonly<{
	semester: OpenSemester;
	renderSemesterPicker?: (flushDraft: () => void) => ReactNode;
	onSubmitted: (sent: SentApplication) => void;
}>) {
	const submit = useAction(api.semesterPlanning.applications.submit.submit);

	const [initialDraft] = useState(
		() =>
			loadDraft(semester._id) ?? { submissionId: createSubmissionId(), values: createEmptyDraft() },
	);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const honeypot = useRef<HTMLInputElement>(null);
	const formElement = useRef<HTMLFormElement>(null);
	const isSent = useRef(false);

	const semesterLabel = formatSemesterName(semester.term, semester.year);
	const today = getOsloDay(Date.now());
	const isLate = today > semester.applicationDeadline;
	const isRunningSemester = isSameSemester(getDayTerm(today), semester);

	const eventProducts = useQuery(api.products.queries.listEvent);
	const products = useMemo(
		() => eventProducts?.filter((product) => product.active && product.unitPriceOre !== undefined),
		[eventProducts],
	);
	const registeredCompany = useRef<RegisteredCompany | null>(null);
	const form = useApplicationForm({
		registeredCompany,
		defaultValues: initialDraft.values,
		products,
		onSubmit: async (application, draft) => {
			const showSubmitError = (message: string) => {
				setSubmitError(message);
				toast.error(COPY.submit.failedTitle, { description: message });
			};
			setSubmitError(null);
			if (!draft.company) return showSubmitError(UNEXPECTED_COMPANY_ERROR);

			try {
				await submit({
					semesterId: semester._id,
					form: {
						...application,
						newCompany: application.newCompany && {
							...application.newCompany,
							logo: application.newCompany.logo as Id<"_storage">,
						},
						companyChanges: application.companyChanges && {
							...application.companyChanges,
							logo: application.companyChanges.logo as Id<"_storage"> | undefined,
						},
						productId: application.productId as Id<"products">,
						billing: {
							...application.billing,
							addressId: application.billing.addressId as Id<"billingAddresses"> | undefined,
						},
					},
					submissionId: initialDraft.submissionId,
					website: honeypot.current?.value || undefined,
				});
			} catch (error) {
				return showSubmitError(formatCompanyError(error));
			}

			isSent.current = true;
			clearDraft(semester._id);
			onSubmitted({ email: application.contact.email, submissionId: initialDraft.submissionId });
		},
		onSubmitInvalid: (draft) => {
			setSubmitError(null);
			const invalidQuestion = findInvalidQuestion(
				findDraftErrors(draft, products, registeredCompany.current),
			);
			if (invalidQuestion) focusQuestion(formElement.current, invalidQuestion);
		},
	});

	const values = useSelector(form.store, (state) => state.values);
	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);
	const hasSubmitAttempt = useSelector(form.store, (state) => state.submissionAttempts > 0);

	const companyId = values.company?.companyId;
	const card = useQuery(
		api.jobListingOrders.form.companyCard,
		companyId ? { companyId: companyId as Id<"companies"> } : "skip",
	);
	registeredCompany.current = card ?? null;

	const answered = useMemo(
		() => countAnsweredQuestions(findDraftErrors(values, products, card)),
		[values, products, card],
	);
	const missing = REQUIRED_QUESTIONS.length - answered;
	const isWarningVisible = hasSubmitAttempt && missing > 0;

	useEffect(() => {
		const openDateSet = new Set(semester.dates);
		const selectedDates = form.getFieldValue("availableDates");
		const openDates = selectedDates.filter((date) => openDateSet.has(date));
		if (openDates.length !== selectedDates.length) form.setFieldValue("availableDates", openDates);
	}, [semester.dates, form]);

	const draft = useMemo(
		() => ({ semesterId: semester._id, submissionId: initialDraft.submissionId, values }),
		[semester._id, initialDraft.submissionId, values],
	);
	const flushDraft = useDraftAutosave(draft, isSent);

	return (
		<>
			<div className="pt-1.5">
				{renderSemesterPicker?.(flushDraft) ?? (
					<p className="m-0 text-caption font-semibold text-muted-foreground">{semesterLabel}</p>
				)}
				<Heading as="h1" size="xl" className="mt-0.5 text-primary">
					{COPY.title}
				</Heading>
				<Deadline date={semester.applicationDeadline} isLate={isLate} />
				{isRunningSemester && (
					<Note tone="warn" className="mt-3.5">
						{COPY.semester.current(
							formatSemesterName(semester.term, semester.year, { inSentence: true }),
						)}
					</Note>
				)}
				<p className="m-0 mt-3.5 text-sm leading-normal">{COPY.lede}</p>
			</div>

			<form
				ref={formElement}
				onSubmit={(event) => {
					event.preventDefault();
					void form.handleSubmit();
				}}
				noValidate
				className="flex flex-1 flex-col"
			>
				<div className="flex-1 pb-6">
					<FormProgress answered={answered} total={REQUIRED_QUESTIONS.length} />

					{/* Bots fill in every field; people never see this one. Its name is one autofill
					    does not recognise, so a browser does not fill it in for a person either. */}
					<div aria-hidden className="absolute -left-[10000px] h-px w-px overflow-hidden">
						<label>
							{COPY.honeypot}
							<input
								ref={honeypot}
								name="navet-hp-field"
								type="text"
								tabIndex={-1}
								autoComplete="off"
								data-1p-ignore
								data-lpignore="true"
							/>
						</label>
					</div>

					<CompanyQuestions form={form} card={card} />
					<EventQuestions form={form} products={products ?? []} />
					<DateQuestions form={form} dates={semester.dates} />
					<PracticalQuestions form={form} />
					<BillingQuestions form={form} termsUrl={semester.termsUrl} />

					{isWarningVisible && (
						<Note tone="bad" role="alert" className="mt-6">
							{COPY.submit.summary(missing)}
						</Note>
					)}
					{submitError && (
						<Note tone="bad" role="alert" className="mt-6">
							<b className="block">{COPY.submit.failedTitle}</b>
							{submitError}
						</Note>
					)}
				</div>

				<SubmitDock
					bleed
					label={COPY.submit.idle}
					busyLabel={COPY.submit.busy}
					isSubmitting={isSubmitting}
					status={
						isWarningVisible
							? COPY.submit.missing(missing)
							: `${answered} / ${REQUIRED_QUESTIONS.length}`
					}
					isStatusError={isWarningVisible}
				/>
			</form>
		</>
	);
}

function Deadline({ date, isLate }: Readonly<{ date: string; isLate: boolean }>) {
	return (
		<Box
			className={cn(
				"mt-3.5 flex gap-2.5 rounded-xl px-[14px] py-3",
				isLate &&
					"border-[color-mix(in_oklab,var(--warning)_45%,var(--border))] bg-[color-mix(in_oklab,var(--warning)_10%,var(--card))]",
			)}
		>
			<CalendarClock aria-hidden className="mt-0.5 size-[18px] flex-none text-primary" />
			<div className="min-w-0">
				<p className="m-0 text-base tabular-nums">
					{isLate ? COPY.deadlinePassed : COPY.deadline}{" "}
					<b className="font-bold text-primary">{formatDay(date, "dayMonthYear")}</b>
				</p>
				{isLate && <p className="m-0 mt-1 text-caption">{COPY.lateNotice}</p>}
			</div>
		</Box>
	);
}
