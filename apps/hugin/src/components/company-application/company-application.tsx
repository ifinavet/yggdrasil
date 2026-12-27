"use client";

import { api } from "@workspace/backend/convex/api";
import { COMPANY_CONTACT_EMAIL } from "@workspace/shared/constants";
import { semesterName } from "@workspace/shared/semester/labels";
import { defaultApplicationSemester, osloToday } from "@workspace/shared/time";
import { Note } from "@workspace/ui/components/note";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useQuery } from "convex/react";
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { FormStatePanel } from "@/components/form-state-panel";
import { draftSemesterId } from "@/lib/company-application";
import { fullDate } from "@/lib/company-application-format";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";
import { storedDraftSemesterId } from "@/lib/company-application-storage";
import { ApplicationForm, type OpenSemester, type SentApplication } from "./application-form";
import { CheckEmailScreen } from "./check-email-screen";
import { InterestForm } from "./interest-form";

export function CompanyApplication() {
	const semesters = useQuery(api.semesterPlanning.semesters.queries.listOpenForApplications);
	const [sent, setSent] = useState<SentApplication | null>(null);

	if (sent) return <CheckEmailScreen {...sent} />;
	if (semesters === undefined) return <FormSkeleton />;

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

	return <OpenSemesters semesters={semesters} onSubmitted={setSent} />;
}

function OpenSemesters({
	semesters,
	onSubmitted,
}: Readonly<{
	semesters: readonly OpenSemester[];
	onSubmitted: (sent: SentApplication) => void;
}>) {
	const [chosenId, setChosenId] = useState<string | null>(() =>
		draftSemesterId(semesters, storedDraftSemesterId(), osloToday(Date.now())),
	);
	const semester =
		semesters.find((candidate) => candidate._id === chosenId) ??
		defaultApplicationSemester(osloToday(Date.now()), semesters);
	if (!semester) return null;

	return (
		<ApplicationForm
			key={semester._id}
			semester={semester}
			onSubmitted={onSubmitted}
			renderSemesterPicker={
				semesters.length > 1
					? (saveDraftNow) => (
							<SemesterPicker
								semesters={semesters}
								value={semester._id}
								onChange={(id) => {
									saveDraftNow();
									setChosenId(id);
								}}
							/>
						)
					: undefined
			}
		/>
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
		<Select value={value} onValueChange={onChange}>
			<SelectTrigger
				size="sm"
				aria-label={COPY.semester.label}
				className="h-auto gap-1 border-0 bg-transparent px-0 py-0 text-[13.5px] font-semibold text-muted-foreground shadow-none hover:text-foreground dark:bg-transparent dark:hover:bg-transparent"
			>
				<SelectValue />
			</SelectTrigger>
			<SelectContent align="start">
				{semesters.map((candidate) => (
					<SelectItem key={candidate._id} value={candidate._id}>
						<span className="flex flex-col items-start gap-0">
							<span className="font-semibold">{semesterName(candidate.term, candidate.year)}</span>
							<span className="text-xs text-muted-foreground">
								{COPY.semester.deadline(fullDate(candidate.applicationDeadline))}
							</span>
						</span>
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

function FormSkeleton() {
	return (
		<div aria-busy className="pt-1.5">
			<span className="sr-only">{COPY.loading}</span>
			<Skeleton className="h-7 w-3/4" />
			<Skeleton className="mt-2 h-4 w-1/2" />
			<Skeleton className="mt-4 h-12 w-full" />
			<Skeleton className="mt-8 h-5 w-1/3" />
			<Skeleton className="mt-4 h-[50px] w-full rounded-xl" />
			<Skeleton className="mt-6 h-[50px] w-full rounded-xl" />
			<Skeleton className="mt-2 h-[50px] w-full rounded-xl" />
		</div>
	);
}
