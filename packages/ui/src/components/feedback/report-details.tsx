"use client";

import type {
	FilterValues,
	RegistrantStatistics,
	ReportQuestion,
} from "@workspace/shared/feedback/report";
import { buildStudyTable, LATE_YEAR } from "@workspace/shared/feedback/studies";
import { DegreeDonut } from "@workspace/ui/components/feedback/degree-donut";
import { RatingColumns } from "@workspace/ui/components/feedback/rating-columns";
import { type ReportContent, RowValue } from "@workspace/ui/components/feedback/report-overview";
import { StudyTable } from "@workspace/ui/components/feedback/study-table";
import { TextAnswerDetails } from "@workspace/ui/components/feedback/text-answer-details";
import { ResultBars } from "@workspace/ui/components/result-bars";
import {
	buildCountResults,
	buildQuestionResults,
	buildQuestionRow,
	summarizeStudies,
} from "@workspace/ui/lib/report-rows";
import type { ReportTopic } from "@workspace/ui/lib/report-view";
import type { ReactNode } from "react";

function StudentDetails({ registrants }: Readonly<{ registrants: RegistrantStatistics }>) {
	const studies = summarizeStudies(registrants);
	const { years, totals } = buildStudyTable(registrants);
	if (!studies) return null;
	return (
		<div className="grid grid-cols-[minmax(0,1fr)] gap-10 @min-[640px]:grid-cols-2">
			<DegreeDonut degrees={studies.row.segments} />
			<ResultBars
				results={buildCountResults(
					years.map((year, index) => ({
						label: year === LATE_YEAR ? `${year}. år og over` : `${year}. år`,
						count: totals[index] ?? 0,
					})),
				)}
			/>
			<div className="@min-[640px]:col-span-2">
				<StudyTable registrants={registrants} />
			</div>
		</div>
	);
}

function RatingValue({ question }: Readonly<{ question: ReportQuestion }>) {
	const { value, unit } = buildQuestionRow(question);
	return <RowValue value={value} unit={unit} className="text-2xl" />;
}

const QuestionGrid = ({
	questions,
	children,
}: Readonly<{
	questions: readonly ReportQuestion[];
	children: (question: ReportQuestion) => ReactNode;
}>) => (
	<div className="grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10 @min-[640px]:grid-cols-2">
		{questions.map((question) => (
			<section key={question.key} className="grid content-start gap-4">
				<div className="flex items-baseline justify-between gap-4">
					<h3 className="min-w-0 font-medium wrap-anywhere">{question.label}</h3>
					{question.type === "rating" && <RatingValue question={question} />}
				</div>
				{children(question)}
			</section>
		))}
	</div>
);

export function ReportDetails({
	topic,
	content: { registrants, ratings, choices, comments, filters },
	filterValues,
	onFilterChange,
}: Readonly<{
	topic: ReportTopic;
	content: ReportContent;
	filterValues: FilterValues;
	onFilterChange: (filterValues: FilterValues) => void;
}>) {
	if (topic === "students") return registrants && <StudentDetails registrants={registrants} />;
	if (topic === "comments")
		return (
			<TextAnswerDetails
				comments={comments}
				filters={filters}
				filterValues={filterValues}
				onFilterChange={onFilterChange}
			/>
		);
	if (topic === "ratings")
		return (
			<QuestionGrid questions={ratings}>
				{(question) => <RatingColumns question={question} />}
			</QuestionGrid>
		);
	return (
		<QuestionGrid questions={choices}>
			{(question) => <ResultBars results={buildQuestionResults(question)} />}
		</QuestionGrid>
	);
}
