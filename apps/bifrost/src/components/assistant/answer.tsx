"use client";

import type { api } from "@workspace/backend/convex/api";
import { renderMarkdown } from "@workspace/shared/markdown";
import { pluralize } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { Skeleton } from "@workspace/ui/components/skeleton";
import type { FunctionReturnType } from "convex/server";
import { ChevronDownIcon } from "lucide-react";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { MailDraft } from "./mail-draft";
import { ProposalCard } from "./proposal-card";
import { ToolCalls } from "./tool-calls";

export type AssistantAnswer = FunctionReturnType<typeof api.assistant.chat.ask>["answer"];
type Sources = AssistantAnswer["sources"];

const AnswerChart = dynamic(() => import("./answer-chart").then((module) => module.AnswerChart), {
	ssr: false,
	loading: () => <Skeleton className="h-64" />,
});

const MAIL_DRAFT_PATTERN = /^```.*\n((?:Emne|Subject):[\s\S]*?)(?:^```[ \t]*$|(?![\s\S]))/im;

export function renderAnswerText(text: string, sources: Sources) {
	return renderMarkdown(text).replaceAll(/<[^<>]*>| ?\[(\d+)\]/g, (mark, number) => {
		const source = sources[Number(number) - 1];
		return source
			? `<sup><a href="${source.url}" target="_blank" rel="noopener noreferrer">${number}</a></sup>`
			: mark;
	});
}

function SourceMenu({ sources }: Readonly<{ sources: Sources }>) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button variant="ghost" size="sm" className="w-fit text-muted-foreground">
					{pluralize(sources.length, "kilde", "kilder")}
					<ChevronDownIcon />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="ph-no-capture w-96 max-w-[calc(100vw-2rem)]">
				{sources.map(({ title, url, detail }, index) => (
					<DropdownMenuItem key={url} asChild className="cursor-pointer items-start">
						<a href={url} target="_blank" rel="noopener noreferrer">
							<span className="text-muted-foreground tabular-nums">{index + 1}</span>
							<span className="min-w-0 wrap-anywhere">
								<span className="block">{title}</span>
								<span className="block text-xs text-muted-foreground">{detail}</span>
							</span>
						</a>
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function Answer({
	answer: { text, sources, proposals, charts, toolCalls = [] },
	isDraft = false,
	action,
}: Readonly<{ answer: AssistantAnswer; isDraft?: boolean; action?: ReactNode }>) {
	const parts = text
		.split(MAIL_DRAFT_PATTERN)
		.map((part, index) => ({ id: index, part, isMail: index % 2 === 1 }));
	return (
		<div className="grid grid-cols-1 gap-2.5">
			{toolCalls.length > 0 && <ToolCalls calls={toolCalls} />}
			{parts.map(({ id, part, isMail }) =>
				isMail ? (
					<MailDraft key={id} text={part} />
				) : (
					<SafeHtml
						key={id}
						html={renderAnswerText(part, sources)}
						className="prose prose-sm dark:prose-invert prose-pre:whitespace-pre-wrap prose-pre:border prose-pre:bg-card prose-pre:font-sans prose-pre:text-card-foreground max-w-none wrap-anywhere empty:hidden [&_sup_a]:px-0.5 [&_sup_a]:font-normal [&_sup_a]:text-muted-foreground [&_sup_a]:no-underline [&_sup_a]:hover:underline [&_table]:wrap-break-word"
					/>
				),
			)}
			{charts?.map((chart, index) => (
				<AnswerChart key={`${index}-${chart.title}`} chart={chart} />
			))}
			{proposals?.map((proposalId) => (
				<ProposalCard key={proposalId} proposalId={proposalId} />
			))}
			{!isDraft && (sources.length > 0 || action) && (
				<div className="-ml-2 flex flex-wrap items-center">
					{sources.length > 0 && <SourceMenu sources={sources} />}
					{action}
				</div>
			)}
		</div>
	);
}
