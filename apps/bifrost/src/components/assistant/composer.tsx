"use client";

import { useForm } from "@tanstack/react-form";
import { MAX_ASSISTANT_QUESTION_LENGTH } from "@workspace/shared/constants";
import { Button } from "@workspace/ui/components/button";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupTextarea,
} from "@workspace/ui/components/input-group";
import { WorkingBorder } from "@workspace/ui/components/working";
import { ArrowUpIcon } from "lucide-react";
import type { KeyboardEvent } from "react";

function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
	if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
	event.preventDefault();
	event.currentTarget.form?.requestSubmit();
}

export function Composer({
	pending,
	onAsk,
}: Readonly<{ pending: boolean; onAsk: (question: string) => void }>) {
	const form = useForm({
		defaultValues: { question: "" },
		onSubmit: ({ value, formApi }) => {
			const question = value.question.trim();
			if (!question || pending) return;
			onAsk(question);
			formApi.reset();
		},
	});
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				void form.handleSubmit();
			}}
		>
			<form.Field name="question">
				{(field) => (
					<WorkingBorder active={pending}>
						<InputGroup>
							<InputGroupTextarea
								aria-label="Spørsmål"
								placeholder="Skriv et spørsmål"
								className="max-h-40 min-h-12"
								maxLength={MAX_ASSISTANT_QUESTION_LENGTH}
								value={field.state.value}
								onChange={(event) => field.handleChange(event.target.value)}
								onKeyDown={submitOnEnter}
							/>
							<InputGroupAddon>
								<span>Svarene kan være feil. Sjekk kilden før du bruker dem.</span>
								<Button
									type="submit"
									size="icon"
									aria-label="Send"
									disabled={pending || !field.state.value.trim()}
								>
									<ArrowUpIcon />
								</Button>
							</InputGroupAddon>
						</InputGroup>
					</WorkingBorder>
				)}
			</form.Field>
		</form>
	);
}
