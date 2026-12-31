import type {
	RegistrantStatistics,
	ReportQuestion,
} from "@workspace/shared/feedback/report";
import { QUOTE_BOX } from "@workspace/ui/components/feedback/answer-list";
import { DegreeDonut } from "@workspace/ui/components/feedback/degree-donut";
import { SegmentBar } from "@workspace/ui/components/segment-strip";
import { Heading } from "@workspace/ui/components/title";
import {
	type AnswerGroup,
	buildQuestionRow,
	getQuestionName,
	isDefaultLabel,
	type ReportFilter,
	type ReportRowContent,
	summarizeStudies,
} from "@workspace/ui/lib/report-rows";
import { REPORT_TOPICS, type ReportTopic } from "@workspace/ui/lib/report-view";
import { cn } from "@workspace/ui/lib/utils";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

const MAX_DOTS = 100;
const QUOTED_GROUPS = 2;
const SHORT_NAMES = new Map([
	["satisfaction", "Arrangementet"],
	["impression", "Inntrykk av bedriften"],
	["expectation", "Levde opp til forventningene"],
]);

function TopicSection({
	topic,
	onOpen,
	children,
}: Readonly<{ topic: ReportTopic; onOpen: (topic: ReportTopic) => void; children: ReactNode }>) {
	return (
		<section className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
			<Heading as="h3" size="lg">
				<button
					type="button"
					data-topic={topic}
					onClick={() => onOpen(topic)}
					className="group flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
				>
					{REPORT_TOPICS[topic]}
					<ChevronRight
						aria-hidden
						className="size-5 flex-none text-muted-foreground transition-transform duration-200 ease-out group-hover:translate-x-1"
					/>
				</button>
			</Heading>
			{children}
		</section>
	);
}

export const RowValue = ({
	value,
	unit,
	className,
}: Readonly<Pick<ReportRowContent, "value" | "unit"> & { className?: string }>) => (
	<span className="flex-none text-sm whitespace-nowrap text-muted-foreground tabular-nums">
		<b className={cn("text-base font-semibold text-foreground", className)}>{value}</b> {unit}
	</span>
);

const QuestionBars = ({ questions }: Readonly<{ questions: readonly ReportQuestion[] }>) => (
	<ul className="grid gap-4">
		{questions.map((question) => {
			const { value, unit, segments } = buildQuestionRow(question);
			return (
				<li key={question.key} className="grid gap-1.5 text-sm">
					<span className="flex items-baseline justify-between gap-4">
						<span className="min-w-0 wrap-anywhere">
							{getQuestionName(question, SHORT_NAMES)}
						</span>
						<RowValue value={value} unit={unit} />
					</span>
					<SegmentBar segments={segments} />
				</li>
			);
		})}
	</ul>
);

function WorkInterest({ question }: Readonly<{ question: ReportQuestion }>) {
	const { value, unit, segments } = buildQuestionRow(question);
	const interestedCount = Number(value);
	return (
		<section className="grid content-start gap-4">
			<div className="flex min-h-11 items-center justify-between gap-4">
				<Heading as="h3" size="lg" className="min-w-0 wrap-anywhere">
					{isDefaultLabel(question) ? "Vil de jobbe hos dere?" : question.label}
				</Heading>
				<RowValue value={value} unit={unit} />
			</div>
			{question.answered > MAX_DOTS ? (
				<SegmentBar segments={segments} />
			) : (
				<span aria-hidden className="flex flex-wrap gap-1.5">
					{Array.from({ length: question.answered }, (_, index) => (
						<span
							key={index}
							className={
								index < interestedCount
									? "size-3.5 rounded-full bg-primary-text"
									: "size-3.5 rounded-full bg-primary-text/15"
							}
						/>
					))}
				</span>
			)}
		</section>
	);
}

export type ReportContent = Readonly<{
	registrants?: RegistrantStatistics;
	ratings: readonly ReportQuestion[];
	workInterest?: ReportQuestion;
	choices: readonly ReportQuestion[];
	comments: readonly AnswerGroup[];
	filters: readonly ReportFilter[];
}>;

export function ReportOverview({
	content: { registrants, ratings, workInterest, choices, comments },
	onOpen,
}: Readonly<{ content: ReportContent; onOpen: (topic: ReportTopic) => void }>) {
	const studies = registrants && summarizeStudies(registrants);
	return (
		<div className="grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-10 @min-[640px]:grid-cols-2">
			{studies && (
				<TopicSection topic="students" onOpen={onOpen}>
					<DegreeDonut degrees={studies.row.segments} />
				</TopicSection>
			)}
			{ratings.length > 0 && (
				<TopicSection topic="ratings" onOpen={onOpen}>
					<QuestionBars questions={ratings} />
				</TopicSection>
			)}
			{workInterest && <WorkInterest question={workInterest} />}
			{comments.length > 0 && (
				<TopicSection topic="comments" onOpen={onOpen}>
					<ul className="grid gap-5">
						{comments.slice(0, QUOTED_GROUPS).map(({ key, label, answers: [answer] }) => (
							<li key={key} className="grid gap-1.5">
								<h4 className="text-sm font-semibold wrap-anywhere">{label}</h4>
								<div className={QUOTE_BOX}>
									<blockquote className="line-clamp-3 text-sm leading-relaxed wrap-anywhere">
										{answer?.text}
									</blockquote>
								</div>
							</li>
						))}
					</ul>
				</TopicSection>
			)}
			{choices.length > 0 && (
				<TopicSection topic="choices" onOpen={onOpen}>
					<QuestionBars questions={choices} />
				</TopicSection>
			)}
		</div>
	);
}
