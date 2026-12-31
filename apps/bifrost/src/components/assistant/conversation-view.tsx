import { api } from "@workspace/backend/convex/api";
import { getHourStart } from "@workspace/shared/time";
import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { Bubble } from "@workspace/ui/components/bubble";
import { Button } from "@workspace/ui/components/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { FileChip } from "@workspace/ui/components/file-chip";
import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { MessageScroller, MessageScrollerItem } from "@workspace/ui/components/message-scroller";
import { Note } from "@workspace/ui/components/note";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Orb } from "@workspace/ui/components/working";
import { useQuery, useQuery_experimental as useSettledQuery } from "convex/react";
import { useEffect, useState } from "react";
import { Answer } from "./answer";
import { AnswerReport } from "./answer-report";
import { useAssistant } from "./assistant-provider";
import { Composer } from "./composer";
import { AnswerProgress } from "./progress";

const SUGGESTION_COUNT = 3;

function Start({ onAsk }: Readonly<{ onAsk: (question: string) => void }>) {
	const [now] = useState(() => getHourStart(Date.now()));
	const suggestions = useSettledQuery({ query: api.assistant.suggestions.list, args: { now } });
	return (
		<div className="flex min-h-0 flex-1 flex-col justify-center-safe gap-5 overflow-y-auto px-(--gutter)">
			<div className="flex justify-center">
				<Orb size={64} />
			</div>
			<EmptyState
				title="Hva lurer du på?"
				className="mx-auto w-full max-w-md justify-items-stretch border-0 p-0"
				action={
					suggestions.status === "pending" ? (
						<div className="w-full">
							<LoadingRegion label="Laster forslag" className="grid gap-2">
								{buildPlaceholderKeys("suggestion", SUGGESTION_COUNT).map((key) => (
									<Skeleton key={key} className="h-9 max-sm:h-11" />
								))}
							</LoadingRegion>
						</div>
					) : (
						suggestions.status === "success" &&
						suggestions.data.map((question) => (
							<Button
								key={question}
								variant="outline"
								className="h-auto w-full text-balance whitespace-normal"
								onClick={() => onAsk(question)}
							>
								{question}
							</Button>
						))
					)
				}
			/>
		</div>
	);
}

export function ConversationView() {
	const {
		conversation: { id, turns, pending, send, stop },
		setSeenId,
	} = useAssistant();
	const finishedId = pending ? undefined : turns.at(-1)?.questionId;
	useEffect(() => {
		if (finishedId) setSeenId(finishedId);
	}, [finishedId, setSeenId]);

	const reports =
		useQuery(api.assistant.reports.listByConversation, id ? { conversationId: id } : "skip") ?? [];
	const reportByTurnId = new Map(reports.map((report) => [report.turnId, report]));
	const blockedTurnId = reports.find(({ isReportable }) => !isReportable)?.turnId;

	return (
		<>
			{turns.length === 0 ? (
				<Start onAsk={send} />
			) : (
				<MessageScroller label="Samtale" buttonLabel="Gå til siste svar" className="px-(--gutter)">
					{turns.map(({ questionId, turnId, question, files, answer, error, stopped }) => {
						const report = turnId && reportByTurnId.get(turnId);
						return (
							<MessageScrollerItem key={questionId} messageId={questionId} scrollAnchor>
								<div className="grid grid-cols-1 gap-5">
									<div className="grid min-w-0 justify-items-end gap-2">
										<Bubble>{question}</Bubble>
										{files?.map(({ fileId, name }) => (
											<FileChip key={fileId} name={name} />
										))}
									</div>
									{answer && (
										<Answer
											answer={answer}
											action={
												report &&
												(report.isReportable || report.isReported) && (
													<AnswerReport turnId={report.turnId} isReported={report.isReported} />
												)
											}
										/>
									)}
									{turnId && turnId === blockedTurnId && (
										<p className="text-caption text-muted-foreground">
											Du kan ikke melde feil i dette svaret eller de neste i samtalen, fordi den har
											brukt noe ikke alle administratorer skal se, en vedlagt fil eller en
											Slack-tråd, eller laget et forslag til endring.
										</p>
									)}
									{!answer && !error && !stopped && <AnswerProgress questionId={questionId} />}
									{!answer && (error || stopped) && (
										<Note
											tone={stopped ? "neutral" : "bad"}
											role={stopped ? "status" : "alert"}
											action={
												<Button variant="outline" size="sm" onClick={() => send(question, files)}>
													Prøv igjen
												</Button>
											}
										>
											{stopped ? "Du stoppet svaret." : error}
										</Note>
									)}
								</div>
							</MessageScrollerItem>
						);
					})}
				</MessageScroller>
			)}
			<Composer pending={pending} onAsk={send} onStop={stop} />
		</>
	);
}
