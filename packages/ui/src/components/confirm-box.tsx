"use client";

import { Box } from "@workspace/ui/components/box";
import {
	ConfirmForm,
	type ConfirmFormProps,
	ConfirmHeading,
	type ConfirmText,
	getConfirmLabels,
	useConfirmation,
} from "@workspace/ui/components/confirm-form";
import { useInlineRegion } from "@workspace/ui/hooks/use-inline-region";
import { cn } from "@workspace/ui/lib/utils";
import { useId } from "react";

export function ConfirmBox({
	title,
	description,
	className,
	children,
	onConfirm,
	onClose,
	...form
}: ConfirmFormProps & ConfirmText & Readonly<{ className?: string; onClose: () => void }>) {
	const { confirm, close } = useConfirmation(onConfirm, onClose);
	const region = useInlineRegion<HTMLElement>(close);
	const id = useId();

	return (
		<Box as="section" ref={region} {...getConfirmLabels(id, description)} className={cn("p-4", className)}>
			<ConfirmForm {...form} onConfirm={confirm} onClose={close}>
				<ConfirmHeading id={id} title={title} description={description} />
				{children}
			</ConfirmForm>
		</Box>
	);
}
