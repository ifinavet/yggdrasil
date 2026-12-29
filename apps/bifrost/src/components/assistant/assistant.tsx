"use client";

import { api } from "@workspace/backend/convex/api";
import { formatOsloDate } from "@workspace/shared/time";
import { Bubble } from "@workspace/ui/components/bubble";
import { Button } from "@workspace/ui/components/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { MessageScroller, MessageScrollerItem } from "@workspace/ui/components/message-scroller";
import { Note } from "@workspace/ui/components/note";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useAction, useQuery } from "convex/react";
import { SquarePenIcon } from "lucide-react";
import { useState } from "react";
import { Answer, type AssistantAnswer } from "./answer";
import { Composer } from "./composer";
import { AnswerProgress } from "./progress";

const EXAMPLES = [
	"Hva ble vedtatt på siste styremøte?",
	"Hvordan holder jeg en bedpres?",
	"Når får en student prikk?",
	"Hva koster en bedriftspresentasjon?",
];

type Turn = { questionId: string; question: string; answer?: AssistantAnswer };

const toMessages = (turns: Turn[]) =>
	turns.flatMap(({ question, answer }) => [
		{ role: "user" as const, text: question },
		...(answer ? [{ role: "assistant" as const, text: answer.text }] : []),
	]);

function Conversation({ onRestart }: Readonly<{ onRestart: () => void }>) {
	const ask = useAction(api.assistant.chat.ask);
	const checkedAt = useQuery(api.assistant.documents.checkedAt, {});
	const { pending, error, run } = useAsyncAction();
	const [turns, setTurns] = useState<Turn[]>([]);

	function send(question: string) {
		const answered = turns.filter(({ answer }) => answer);
		const turn = { questionId: crypto.randomUUID(), question };
		setTurns([...answered, turn]);
		void run(
			() => ask({ messages: toMessages([...answered, turn]), questionId: turn.questionId }),
			(answer) => setTurns([...answered, { ...turn, answer }]),
			"Noe gikk galt. Prøv igjen.",
		);
	}

	return (
		<>
			<div className="flex min-h-8 flex-wrap items-center justify-end gap-1 sm:gap-2">
				{checkedAt && (
					<p className="mr-auto text-xs text-muted-foreground">
						Drive ble sist sjekket {formatOsloDate(checkedAt, "d. MMMM 'kl.' HH.mm")}
					</p>
				)}
				{turns.length > 0 && (
					<Button variant="ghost" size="sm" onClick={onRestart}>
						<SquarePenIcon />
						Ny samtale
					</Button>
				)}
			</div>
			{turns.length === 0 ? (
				<div className="flex min-h-0 flex-1 flex-col justify-center-safe overflow-y-auto">
					<EmptyState
						title="Hva lurer du på?"
						action={EXAMPLES.map((example) => (
							<Button
								key={example}
								variant="outline"
								className="h-auto max-w-full whitespace-normal"
								onClick={() => send(example)}
							>
								{example}
							</Button>
						))}
					>
						Få svar fra styrereferater, veiledninger, maler og retningslinjer. Samtalen lagres ikke
						og forsvinner når du forlater siden.
					</EmptyState>
				</div>
			) : (
				<MessageScroller label="Samtale" buttonLabel="Gå til siste svar">
					{turns.map(({ questionId, question, answer }, index) => (
						<MessageScrollerItem key={questionId} messageId={String(index)} scrollAnchor>
							<div className="grid grid-cols-1 gap-5">
								<Bubble className="ml-auto">{question}</Bubble>
								{answer && <Answer answer={answer} />}
								{!answer && pending && <AnswerProgress questionId={questionId} />}
								{!answer && error && (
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

export function Assistant() {
	const [conversation, setConversation] = useState(0);
	return (
		<div className="ph-no-capture mx-auto flex h-[calc(100svh-8rem)] min-h-96 w-full max-w-3xl flex-col gap-3">
			<Conversation key={conversation} onRestart={() => setConversation(conversation + 1)} />
		</div>
	);
}
