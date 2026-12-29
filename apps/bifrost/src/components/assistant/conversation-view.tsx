import { Bubble } from "@workspace/ui/components/bubble";
import { Button } from "@workspace/ui/components/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { MessageScroller, MessageScrollerItem } from "@workspace/ui/components/message-scroller";
import { Note } from "@workspace/ui/components/note";
import { Orb } from "@workspace/ui/components/working";
import { useEffect } from "react";
import { Answer } from "./answer";
import { useAssistant } from "./assistant-provider";
import { Composer } from "./composer";
import { AnswerProgress } from "./progress";

const EXAMPLES = [
	"Hva ble vedtatt på siste styremøte?",
	"Hvordan holder jeg en bedpres?",
	"Hva koster en bedriftspresentasjon?",
];

function Start({ onAsk }: Readonly<{ onAsk: (question: string) => void }>) {
	return (
		<div className="flex min-h-0 flex-1 flex-col justify-center-safe gap-5 overflow-y-auto px-(--gutter)">
			<div className="flex justify-center">
				<Orb size={64} />
			</div>
			<EmptyState
				title="Hva lurer du på?"
				action={EXAMPLES.map((example) => (
					<Button
						key={example}
						variant="outline"
						className="h-auto max-w-full whitespace-normal"
						onClick={() => onAsk(example)}
					>
						{example}
					</Button>
				))}
			/>
		</div>
	);
}

export function ConversationView() {
	const {
		conversation: { turns, pending, send, stop },
		setSeenId,
	} = useAssistant();
	const finishedId = pending ? undefined : turns.at(-1)?.questionId;
	useEffect(() => {
		if (finishedId) setSeenId(finishedId);
	}, [finishedId, setSeenId]);

	return (
		<>
			{turns.length === 0 ? (
				<Start onAsk={send} />
			) : (
				<MessageScroller label="Samtale" buttonLabel="Gå til siste svar" className="px-(--gutter)">
					{turns.map(({ questionId, question, answer, error, stopped }) => (
						<MessageScrollerItem key={questionId} messageId={questionId} scrollAnchor>
							<div className="grid grid-cols-1 gap-5">
								<Bubble className="ml-auto">{question}</Bubble>
								{answer && <Answer answer={answer} />}
								{!answer && !error && !stopped && <AnswerProgress questionId={questionId} />}
								{!answer && (error || stopped) && (
									<Note
										tone={stopped ? "neutral" : "bad"}
										role={stopped ? "status" : "alert"}
										action={
											<Button variant="outline" size="sm" onClick={() => send(question)}>
												Prøv igjen
											</Button>
										}
									>
										{stopped ? "Du stoppet svaret." : error}
									</Note>
								)}
							</div>
						</MessageScrollerItem>
					))}
				</MessageScroller>
			)}
			<Composer pending={pending} onAsk={send} onStop={stop} />
		</>
	);
}
