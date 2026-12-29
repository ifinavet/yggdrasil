import { api } from "@workspace/backend/convex/api";
import { ASSISTANT_RETENTION_DAYS } from "@workspace/shared/constants";
import { formatOsloDate } from "@workspace/shared/time";
import { Bubble } from "@workspace/ui/components/bubble";
import { Button } from "@workspace/ui/components/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { MessageScroller, MessageScrollerItem } from "@workspace/ui/components/message-scroller";
import { Note } from "@workspace/ui/components/note";
import { useQuery } from "convex/react";
import { useEffect } from "react";
import { Answer } from "./answer";
import { useAssistant } from "./assistant-provider";
import { Composer } from "./composer";
import { AnswerProgress } from "./progress";

const EXAMPLES = [
	"Hva ble vedtatt på siste styremøte?",
	"Hvordan holder jeg en bedpres?",
	"Når får en student prikk?",
	"Hva koster en bedriftspresentasjon?",
];

function Start({ onAsk }: Readonly<{ onAsk: (question: string) => void }>) {
	const checkedAt = useQuery(api.assistant.documents.checkedAt, {});
	return (
		<div className="flex min-h-0 flex-1 flex-col justify-center-safe gap-3 overflow-y-auto">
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
			>
				Få svar fra styrereferater, veiledninger, maler og Bifrost.
			</EmptyState>
			<p className="text-center text-xs text-muted-foreground">
				Bare du kan se samtalene dine. De slettes {ASSISTANT_RETENTION_DAYS} dager etter siste
				spørsmål. Ikke skriv inn sensitive opplysninger.
				{checkedAt &&
					` Drive ble sist sjekket ${formatOsloDate(checkedAt, "d. MMMM 'kl.' HH.mm")}.`}
			</p>
		</div>
	);
}

export function ConversationView() {
	const {
		conversation: { turns, pending, send },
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
				<MessageScroller label="Samtale" buttonLabel="Gå til siste svar">
					{turns.map(({ questionId, question, answer, error }) => (
						<MessageScrollerItem key={questionId} messageId={questionId} scrollAnchor>
							<div className="grid grid-cols-1 gap-5">
								<Bubble className="ml-auto">{question}</Bubble>
								{answer && <Answer answer={answer} />}
								{!answer && !error && <AnswerProgress questionId={questionId} />}
								{error && (
									<Note
										tone="bad"
										role="alert"
										action={
											<Button variant="outline" size="sm" onClick={() => send(question)}>
												Prøv igjen
											</Button>
										}
									>
										{error}
									</Note>
								)}
							</div>
						</MessageScrollerItem>
					))}
				</MessageScroller>
			)}
			<Composer pending={pending} onAsk={send} />
		</>
	);
}
