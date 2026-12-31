"use client";

import type {
	RegistrantStatistics,
	ReportQuestion,
} from "@workspace/shared/feedback/report";
import { buildStudyTable, LATE_YEAR } from "@workspace/shared/feedback/studies";
import { matchesSearch } from "@workspace/shared/utils";
import { AnswerList } from "@workspace/ui/components/feedback/answer-list";
import { DegreeDonut } from "@workspace/ui/components/feedback/degree-donut";
import { RatingColumns } from "@workspace/ui/components/feedback/rating-columns";
import { type ReportContent, RowValue } from "@workspace/ui/components/feedback/report-overview";
import { StudyTable } from "@workspace/ui/components/feedback/study-table";
import { ResultBars } from "@workspace/ui/components/result-bars";
import { SearchField } from "@workspace/ui/components/search-field";
import { Heading } from "@workspace/ui/components/title";
import {
	buildCountResults,
	buildQuestionResults,
	buildQuestionRow,
	summarizeStudies,
} from "@workspace/ui/lib/report-rows";
import type { ReportTopic } from "@workspace/ui/lib/report-topics";
import { type ReactNode, useState } from "react";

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

function CommentDetails({ comments }: Readonly<Pick<ReportContent, "comments">>) {
	const [search, setSearch] = useState("");
	const groups = comments
		.map((group) => ({
			...group,
			answers: group.answers.filter(({ text }) => matchesSearch([text], search)),
		}))
		.filter(({ answers }) => answers.length > 0);
	return (
		<div className="grid grid-cols-[minmax(0,1fr)] gap-8">
			<SearchField
				value={search}
				onChange={setSearch}
				placeholder="Søk i svarene"
				className="max-w-sm"
			/>
			{groups.length === 0 && <p className="text-sm text-muted-foreground">Ingen treff.</p>}
			<AnswerList groups={groups} />
		</div>
	);
}

export function ReportDetails({
	topic,
	content: { registrants, ratings, choices, comments },
}: Readonly<{ topic: ReportTopic; content: ReportContent }>) {
	if (topic === "students") return registrants && <StudentDetails registrants={registrants} />;
	if (topic === "comments") return <CommentDetails comments={comments} />;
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
