"use client";

import { useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { semesterName } from "@workspace/shared/semester/labels";
import { isSameSemester, osloToday, termOfDay } from "@workspace/shared/time";
import { Note } from "@workspace/ui/components/note";
import { cn } from "@workspace/ui/lib/utils";
import { useAction, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { CalendarClock } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { FormProgress } from "@/components/form-progress";
import { SubmitDock } from "@/components/submit-dock";
import {
	answeredCount,
	draftErrors,
	emptyDraft,
	firstInvalidQuestion,
	REQUIRED_QUESTIONS,
} from "@/lib/company-application";
import { fullDate } from "@/lib/company-application-format";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";
import { clearDraft, loadDraft, newSubmissionId } from "@/lib/company-application-storage";
import type { CompanyOnFile } from "@/lib/company-changes";
import { companyErrorMessage, UNEXPECTED_COMPANY_ERROR } from "@/lib/company-error-message";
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
	renderSemesterPicker?: (saveDraftNow: () => void) => ReactNode;
	onSubmitted: (sent: SentApplication) => void;
}>) {
	const submit = useAction(api.semesterPlanning.applications.submit.submit);

	const [initial] = useState(
		() => loadDraft(semester._id) ?? { submissionId: newSubmissionId(), values: emptyDraft() },
	);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const honeypot = useRef<HTMLInputElement>(null);
	const formElement = useRef<HTMLFormElement>(null);
	const sent = useRef(false);

	const semesterLabel = semesterName(semester.term, semester.year);
	const today = osloToday(Date.now());
	const late = today > semester.applicationDeadline;
	const isRunningSemester = isSameSemester(termOfDay(today), semester);

	const eventProducts = useQuery(api.products.queries.listEvent);
	const products = useMemo(
		() => eventProducts?.filter((product) => product.active && product.unitPriceOre !== undefined),
		[eventProducts],
	);
	const companyOnFile = useRef<CompanyOnFile | null>(null);
	const form = useApplicationForm({
		companyOnFile,
		defaultValues: initial.values,
		products,
		onSubmit: async (application, draft) => {
			const fail = (message: string) => {
				setSubmitError(message);
				toast.error(COPY.submit.failedTitle, { description: message });
			};
			setSubmitError(null);
			if (!draft.company) return fail(UNEXPECTED_COMPANY_ERROR);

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
					submissionId: initial.submissionId,
					website: honeypot.current?.value || undefined,
				});
			} catch (error) {
				return fail(companyErrorMessage(error));
			}

			sent.current = true;
			clearDraft(semester._id);
			onSubmitted({ email: application.contact.email, submissionId: initial.submissionId });
		},
		onSubmitInvalid: (draft) => {
			setSubmitError(null);
			const first = firstInvalidQuestion(draftErrors(draft, products, companyOnFile.current));
			if (first) focusQuestion(formElement.current, first);
		},
	});

	const values = useSelector(form.store, (state) => state.values);
	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);
	const attempted = useSelector(form.store, (state) => state.submissionAttempts > 0);

	const companyId = values.company?.companyId;
	const card = useQuery(
		api.jobListingOrders.form.companyCard,
		companyId ? { companyId: companyId as Id<"companies"> } : "skip",
	);
	companyOnFile.current = card ?? null;

	const answered = useMemo(
		() => answeredCount(draftErrors(values, products, card)),
		[values, products, card],
	);
	const missing = REQUIRED_QUESTIONS.length - answered;
	const showMissing = attempted && missing > 0;

	useEffect(() => {
		const open = new Set(semester.dates);
		const chosen = form.getFieldValue("availableDates");
		const kept = chosen.filter((date) => open.has(date));
		if (kept.length !== chosen.length) form.setFieldValue("availableDates", kept);
	}, [semester.dates, form]);

	const draft = useMemo(
		() => ({ semesterId: semester._id, submissionId: initial.submissionId, values }),
		[semester._id, initial.submissionId, values],
	);
	const saveDraftNow = useDraftAutosave(draft, sent);

	return (
		<>
			<div className="pt-1.5">
				{renderSemesterPicker?.(saveDraftNow) ?? (
					<p className="m-0 text-[13.5px] font-semibold text-muted-foreground">{semesterLabel}</p>
				)}
				<h1 className="m-0 mt-0.5 text-[21px] leading-[1.22] font-bold tracking-[-0.015em] text-primary dark:text-primary-foreground">
					{COPY.title}
				</h1>
				<Deadline date={semester.applicationDeadline} late={late} />
				{isRunningSemester && (
					<Note tone="warn" className="mt-3.5">
						{COPY.semester.current(
							semesterName(semester.term, semester.year, { inSentence: true }),
						)}
					</Note>
				)}
				<p className="m-0 mt-3.5 text-[14.5px] leading-normal">{COPY.lede}</p>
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

					{showMissing && (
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
						showMissing
							? COPY.submit.missing(missing)
							: `${answered} / ${REQUIRED_QUESTIONS.length}`
					}
					statusIsError={showMissing}
				/>
			</form>
		</>
	);
}

function Deadline({ date, late }: Readonly<{ date: string; late: boolean }>) {
	return (
		<div
			className={cn(
				"mt-3.5 flex gap-2.5 rounded-xl border px-[14px] py-3",
				late
					? "border-[color-mix(in_oklab,var(--warning)_45%,var(--border))] bg-[color-mix(in_oklab,var(--warning)_10%,var(--card))]"
					: "border-border bg-card",
			)}
		>
			<CalendarClock
				aria-hidden
				className="mt-0.5 size-[18px] flex-none text-primary dark:text-primary-foreground"
			/>
			<div className="min-w-0">
				<p className="m-0 text-[15px] leading-[1.35] tabular-nums">
					{late ? COPY.deadlinePassed : COPY.deadline}{" "}
					<b className="font-bold text-primary dark:text-primary-foreground">{fullDate(date)}</b>
				</p>
				{late && <p className="m-0 mt-1 text-[13.5px] leading-[1.45]">{COPY.lateNotice}</p>}
			</div>
		</div>
	);
}
