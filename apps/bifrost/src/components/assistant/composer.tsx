"use client";

import { useForm } from "@tanstack/react-form";
import { MAX_ASSISTANT_QUESTION_LENGTH } from "@workspace/shared/constants";
import { ATTACHMENT_ACCEPT } from "@workspace/shared/files";
import { Button } from "@workspace/ui/components/button";
import { FileButton } from "@workspace/ui/components/file-button";
import { FileChip } from "@workspace/ui/components/file-chip";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupTextarea,
} from "@workspace/ui/components/input-group";
import { WorkingBorder } from "@workspace/ui/components/working";
import { ArrowUpIcon, PaperclipIcon, SquareIcon } from "lucide-react";
import { type ClipboardEvent, type KeyboardEvent, useId } from "react";
import type { AttachedFile } from "./pending-question";
import { useAttachments } from "./use-attachments";

function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
	if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
	event.preventDefault();
	event.currentTarget.form?.requestSubmit();
}

export function Composer({
	pending,
	onAsk,
	onStop,
}: Readonly<{
	pending: boolean;
	onAsk: (question: string, files?: AttachedFile[]) => void;
	onStop: () => void;
}>) {
	const fileInputId = useId();
	const { attachments, files, isUploading, attach, remove, clear } = useAttachments();
	const form = useForm({
		defaultValues: { question: "" },
		onSubmit: ({ value, formApi }) => {
			const question = value.question.trim();
			if (!question || pending || isUploading) return;
			onAsk(question, files.length > 0 ? files : undefined);
			clear();
			formApi.reset();
		},
	});

	function pasteFiles(event: ClipboardEvent) {
		const { files: pasted } = event.clipboardData;
		if (pasted.length === 0 || event.clipboardData.getData("text/plain")) return;
		event.preventDefault();
		attach(...pasted);
	}

	return (
		<form
			className="px-(--gutter)"
			onSubmit={(event) => {
				event.preventDefault();
				void form.handleSubmit();
			}}
		>
			{attachments.length > 0 && (
				<ul aria-label="Vedlagte filer" className="flex flex-wrap gap-2 pb-2">
					{attachments.map(({ key, name, fileId }) => (
						<li key={key} className="flex max-w-full min-w-0">
							<FileChip name={name} pending={!fileId} onRemove={() => remove(key)} />
						</li>
					))}
				</ul>
			)}
			<form.Field name="question">
				{(field) => (
					<WorkingBorder active={pending}>
						<InputGroup>
							<InputGroupAddon>
								<FileButton
									id={fileInputId}
									accept={ATTACHMENT_ACCEPT}
									multiple
									variant="ghost"
									size="icon"
									aria-label="Legg ved filer"
									icon={<PaperclipIcon />}
									onSelect={attach}
								/>
							</InputGroupAddon>
							<InputGroupTextarea
								aria-label="Spørsmål"
								placeholder="Skriv et spørsmål"
								className="max-h-40 min-h-12"
								maxLength={MAX_ASSISTANT_QUESTION_LENGTH}
								value={field.state.value}
								onChange={(event) => field.handleChange(event.target.value)}
								onKeyDown={submitOnEnter}
								onPaste={pasteFiles}
							/>
							<InputGroupAddon>
								{pending ? (
									<Button
										key="stop"
										type="button"
										variant="destructive"
										size="icon"
										aria-label="Stopp svaret"
										onClick={onStop}
									>
										<SquareIcon className="fill-current" />
									</Button>
								) : (
									<Button
										key="send"
										type="submit"
										size="icon"
										aria-label="Send"
										disabled={isUploading || !field.state.value.trim()}
									>
										<ArrowUpIcon />
									</Button>
								)}
							</InputGroupAddon>
						</InputGroup>
					</WorkingBorder>
				)}
			</form.Field>
		</form>
	);
}
