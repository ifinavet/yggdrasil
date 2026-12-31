"use client";

import type { ReportTextAnswer } from "@workspace/shared/feedback/report";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import type { AnswerGroup } from "@workspace/ui/lib/report-rows";
import { cn } from "@workspace/ui/lib/utils";
import { ChevronDown, Eye, EyeOff } from "lucide-react";
import { useState } from "react";

export const QUOTE_BOX = "rounded-lg bg-muted/60 px-4 py-3 text-foreground max-sm:py-3";
const COLLAPSED_ANSWERS = 4;
const MAX_COLLAPSED = COLLAPSED_ANSWERS + 1;

export type AnswerControls = Readonly<{
	isLocked: boolean;
	onToggle: (answer: ReportTextAnswer) => void;
}>;

function AnswerToggle({
	answer,
	controls: { isLocked, onToggle },
}: Readonly<{ answer: ReportTextAnswer; controls: AnswerControls }>) {
	const hint = answer.visible ? "Skjul svaret fra rapporten" : "Vis svaret i rapporten";
	const Icon = answer.visible ? Eye : EyeOff;
	return (
		<ActionButton
			type="button"
			hint={hint}
			variant="ghost"
			size="icon-sm"
			disabled={isLocked}
			aria-label={`${hint}: ${answer.text}`}
			aria-pressed={answer.visible}
			className="text-muted-foreground"
			onClick={() => onToggle(answer)}
		>
			<Icon aria-hidden />
		</ActionButton>
	);
}

export function AnswerQuotes({
	answers,
	controls,
	quoteClassName,
}: Readonly<{
	answers: readonly ReportTextAnswer[];
	controls?: AnswerControls;
	quoteClassName?: string;
}>) {
	const [hasExpanded, setExpanded] = useState(false);
	const isExpanded = hasExpanded || answers.length <= MAX_COLLAPSED;
	const shownAnswers = isExpanded ? answers : answers.slice(0, COLLAPSED_ANSWERS);
	return (
		<>
			<ul className="w-full">
				{shownAnswers.map((answer) => (
					<li key={answer.id} className="flex items-start gap-3 text-sm">
						<blockquote
							className={cn(
								"min-w-0 flex-1 py-1.5 leading-relaxed wrap-anywhere whitespace-pre-wrap max-sm:py-2.5",
								quoteClassName,
								!answer.visible && "text-muted-foreground line-through",
							)}
						>
							{answer.text}
						</blockquote>
						{controls && <AnswerToggle answer={answer} controls={controls} />}
					</li>
				))}
			</ul>
			{!isExpanded && (
				<Button
					type="button"
					variant="ghost"
					size="sm"
					className="-ml-3 text-muted-foreground max-sm:min-h-11"
					onClick={() => setExpanded(true)}
				>
					<ChevronDown aria-hidden />
					{answers.length - shownAnswers.length} til
				</Button>
			)}
		</>
	);
}

export const AnswerList = ({
	groups,
	controls,
}: Readonly<{ groups: readonly AnswerGroup[]; controls?: AnswerControls }>) =>
	groups.map(({ key, label, answers }) => (
		<section key={key} className="grid justify-items-start gap-1">
			<h3 className="text-sm font-semibold">{label}</h3>
			<AnswerQuotes answers={answers} controls={controls} />
		</section>
	));
