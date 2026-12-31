"use client";

import { api } from "@workspace/backend/convex/api";
import { COMPANY_CONTACT_EMAIL } from "@workspace/shared/constants";
import { formatSemesterName } from "@workspace/shared/semester/labels";
import { formatDay, getOsloDay, pickDefaultSemester } from "@workspace/shared/time";
import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Note } from "@workspace/ui/components/note";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useAction, useQuery } from "convex/react";
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { EmailCheckScreen } from "@/components/email-check-screen";
import { FormStatePanel } from "@/components/form-state-panel";
import { selectDraftSemesterId } from "@/lib/company-application";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";
import { loadDraftSemesterId } from "@/lib/company-application-storage";
import { ApplicationForm, type OpenSemester, type SentApplication } from "./application-form";
import { InterestForm } from "./interest-form";

export function CompanyApplication() {
	const semesters = useQuery(api.semesterPlanning.semesters.queries.listOpenForApplications);
	const [sentApplication, setSentApplication] = useState<SentApplication | null>(null);
	const resend = useAction(api.semesterPlanning.applications.submit.resendConfirmation);

	if (sentApplication) {
		const { email, submissionId } = sentApplication;
		return (
			<EmailCheckScreen
				body={COPY.checkEmail.body(email)}
				onResend={() => resend({ submissionId })}
			/>
		);
	}
	if (semesters === undefined) return <ApplicationFormSkeleton />;

	if (semesters.length === 0) {
		return (
			<FormStatePanel
				icon={<CalendarDays aria-hidden className="size-6" />}
				title={COPY.closed.title}
				body={COPY.closed.body}
				action={
					<>
						<Note>
							{COPY.closed.question}{" "}
							<a
								href={`mailto:${COMPANY_CONTACT_EMAIL}`}
								className="font-semibold underline underline-offset-[3px]"
							>
								{COMPANY_CONTACT_EMAIL}
							</a>
						</Note>
						<InterestForm />
					</>
				}
			/>
		);
	}

	return <OpenSemesters semesters={semesters} onSubmitted={setSentApplication} />;
}

function OpenSemesters({
	semesters,
	onSubmitted,
}: Readonly<{
	semesters: readonly OpenSemester[];
	onSubmitted: (sent: SentApplication) => void;
}>) {
	const [selectedSemesterId, setSelectedSemesterId] = useState<string | null>(() =>
		selectDraftSemesterId(semesters, loadDraftSemesterId(), getOsloDay(Date.now())),
	);
	const semester =
		semesters.find((candidate) => candidate._id === selectedSemesterId) ??
		pickDefaultSemester(getOsloDay(Date.now()), semesters);
	if (!semester) return null;

	return (
		<ApplicationForm
			key={semester._id}
			semester={semester}
			onSubmitted={onSubmitted}
			renderSemesterPicker={
				semesters.length > 1
					? (flushDraft) => (
							<SemesterPicker
								semesters={semesters}
								value={semester._id}
								onChange={(id) => {
									flushDraft();
									setSelectedSemesterId(id);
								}}
							/>
						)
					: undefined
			}
		/>
	);
}

function renderSemesterOption(semester: OpenSemester | undefined) {
	if (!semester) return null;
	return (
		<span className="flex flex-col items-start gap-0">
			<span className="font-semibold">{formatSemesterName(semester.term, semester.year)}</span>
			<span className="text-xs text-muted-foreground">
				{COPY.semester.deadline(formatDay(semester.applicationDeadline, "dayMonthYear"))}
			</span>
		</span>
	);
}

function SemesterPicker({
	semesters,
	value,
	onChange,
}: Readonly<{
	semesters: readonly OpenSemester[];
	value: string;
	onChange: (id: string) => void;
}>) {
	return (
		<OptionSelect
			value={value}
			onChange={onChange}
			options={semesters.map((candidate) => candidate._id)}
			optionLabel={(id) => renderSemesterOption(semesters.find(({ _id }) => _id === id))}
			size="sm"
			aria-label={COPY.semester.label}
			align="start"
			className="h-auto w-fit gap-1 border-0 bg-transparent px-0 py-0 text-caption font-semibold text-muted-foreground shadow-none hover:text-foreground dark:bg-transparent dark:hover:bg-transparent"
		/>
	);
}

function ApplicationFormSkeleton() {
	return (
		<LoadingRegion label={COPY.loading} className="pt-1.5">
			<Skeleton className="h-7 w-3/4" />
			<Skeleton className="mt-2 h-4 w-1/2" />
			<Skeleton className="mt-4 h-12 w-full" />
			<Skeleton className="mt-8 h-5 w-1/3" />
			<Skeleton className="mt-4 h-[50px] w-full rounded-xl" />
			<Skeleton className="mt-6 h-[50px] w-full rounded-xl" />
			<Skeleton className="mt-2 h-[50px] w-full rounded-xl" />
		</LoadingRegion>
	);
}
