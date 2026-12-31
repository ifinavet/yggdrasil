"use client";

import { useForm } from "@tanstack/react-form";
import { MAX_OFFER_COMMENT_LENGTH } from "@workspace/shared/semester/limits";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import { FieldError } from "@workspace/ui/components/field";
import { TextareaField } from "@workspace/ui/components/form-fields";
import { type ReactNode, useState } from "react";
import { z } from "zod";

type CommentField = {
	label: string;
	requiredMessage?: string;
};

export type ConfirmFormProps = Readonly<{
	comment?: CommentField;
	error?: string;
	confirmLabel: string;
	confirmHint?: string;
	isDestructive?: boolean;
	disabled?: boolean;
	cancelLabel?: string;
	children?: ReactNode;
	onConfirm: (comment: string | undefined) => unknown;
}>;

export type ConfirmText = Readonly<{ title: string; description: ReactNode }>;

function buildCommentSchema(comment: CommentField | undefined) {
	const text = z
		.string()
		.trim()
		.max(MAX_OFFER_COMMENT_LENGTH, `Kommentaren kan ha høyst ${MAX_OFFER_COMMENT_LENGTH} tegn.`);
	return z.object({
		comment: comment?.requiredMessage ? text.min(1, comment.requiredMessage) : text,
	});
}

export function useConfirmation(onConfirm: ConfirmFormProps["onConfirm"], onClose: () => void) {
	const [isPending, setIsPending] = useState(false);
	const confirm = async (comment: string | undefined) => {
		setIsPending(true);
		try {
			if ((await onConfirm(comment)) !== false) onClose();
		} finally {
			setIsPending(false);
		}
	};
	const close = () => {
		if (!isPending) onClose();
	};
	return { confirm, close };
}

export function ConfirmHeading({
	id,
	title,
	description,
}: Readonly<{ id: string; title: string; description?: ReactNode }>) {
	return (
		<div className="grid min-w-0 gap-1.5">
			<h2 id={`${id}-title`} className="font-semibold text-base wrap-anywhere">
				{title}
			</h2>
			{description && (
				<div id={`${id}-description`} className="text-muted-foreground text-sm">
					{description}
				</div>
			)}
		</div>
	);
}

export function getConfirmLabels(id: string, description: ReactNode) {
	return {
		"aria-labelledby": `${id}-title`,
		"aria-describedby": description ? `${id}-description` : undefined,
	};
}

export function ConfirmForm({
	comment,
	error,
	confirmLabel,
	confirmHint,
	isDestructive = false,
	disabled = false,
	cancelLabel = "Avbryt",
	children,
	onConfirm,
	onClose,
}: ConfirmFormProps & Readonly<{ onClose: () => void }>) {
	const form = useForm({
		defaultValues: { comment: "" },
		validators: { onSubmit: buildCommentSchema(comment) },
		onSubmit: async ({ value }) => {
			if (!disabled) await onConfirm(value.comment.trim() || undefined);
		},
	});

	return (
		<form
			noValidate
			className="grid min-w-0 gap-4"
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
		>
			{children}
			{comment && (
				<form.Field name="comment">
					{(field) => <TextareaField field={field} label={comment.label} rows={3} />}
				</form.Field>
			)}
			<form.Subscribe
				selector={({ isSubmitting, submissionAttempts }) => ({
					isSubmitting,
					hasSubmitted: submissionAttempts > 0,
				})}
			>
				{({ isSubmitting, hasSubmitted }) => (
					<>
						{error && hasSubmitted && <FieldError>{error}</FieldError>}
						<div className="flex flex-wrap justify-end gap-2">
							<Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>
								{cancelLabel}
							</Button>
							<ActionButton
								hint={confirmHint ?? ""}
								type="submit"
								variant={isDestructive ? "destructive" : "default"}
								disabled={disabled || isSubmitting}
							>
								{isSubmitting ? "Jobber …" : confirmLabel}
							</ActionButton>
						</div>
					</>
				)}
			</form.Subscribe>
		</form>
	);
}
