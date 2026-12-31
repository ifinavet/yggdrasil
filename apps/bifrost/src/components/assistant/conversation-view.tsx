import { api } from "@workspace/backend/convex/api";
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
import { useQuery } from "convex/react";
import { useEffect } from "react";
import { Answer } from "./answer";
import { AnswerReport } from "./answer-report";
import { useAssistant } from "./assistant-provider";
import { Composer } from "./composer";
import { AnswerProgress } from "./progress";
import { useSuggestions } from "./use-suggestions";

const SUGGESTION_COUNT = 3;

function StartView({ onAsk }: Readonly<{ onAsk: (question: string) => void }>) {
	const suggestions = useSuggestions();
	return (
		<div className="flex min-h-0 flex-1 flex-col justify-center-safe gap-5 overflow-y-auto px-(--gutter)">
			<div className="flex justify-center">
				<Orb size={64} />
			</div>
			<EmptyState
				title="Hva lurer du på?"
				className="mx-auto w-full max-w-md justify-items-stretch border-0 p-0"
				action={
					!suggestions ? (
						<div className="w-full">
							<LoadingRegion label="Laster forslag" className="grid gap-2">
								{buildPlaceholderKeys("suggestion", SUGGESTION_COUNT).map((key) => (
									<Skeleton key={key} className="h-9 max-sm:h-11" />
								))}
							</LoadingRegion>
						</div>
					) : (
						suggestions.map((question) => (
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
	const answeredQuestionId = pending ? undefined : turns.at(-1)?.questionId;
	useEffect(() => {
		if (answeredQuestionId) setSeenId(answeredQuestionId);
	}, [answeredQuestionId, setSeenId]);

	const reports =
		useQuery(api.assistant.reports.listByConversation, id ? { conversationId: id } : "skip") ?? [];
	const reportByTurnId = new Map(reports.map((report) => [report.turnId, report]));
	const blockedTurnId = reports.find(({ isReportable }) => !isReportable)?.turnId;

	return (
		<>
			{turns.length === 0 ? (
				<StartView onAsk={send} />
			) : (
				<MessageScroller label="Samtale" buttonLabel="Gå til siste svar" className="px-(--gutter)">
					{turns.map(({ questionId, turnId, question, files, answer, error, isStopped }) => {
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
									{!answer && !error && !isStopped && <AnswerProgress questionId={questionId} />}
									{!answer && (error || isStopped) && (
										<Note
											tone={isStopped ? "neutral" : "bad"}
											role={isStopped ? "status" : "alert"}
											action={
												<Button variant="outline" size="sm" onClick={() => send(question, files)}>
													Prøv igjen
												</Button>
											}
										>
											{isStopped ? "Du stoppet svaret." : error}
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
