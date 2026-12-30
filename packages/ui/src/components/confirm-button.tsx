"use client";

import {
	ConfirmForm,
	type ConfirmFormProps,
	type ConfirmText,
	useConfirmation,
} from "@workspace/ui/components/confirm-form";
import { TitledPopover } from "@workspace/ui/components/titled-popover";
import { type ReactElement, useState } from "react";

export function ConfirmButton({
	trigger,
	title,
	description,
	align,
	children,
	onConfirm,
	...form
}: ConfirmFormProps &
	ConfirmText &
	Readonly<{ trigger: ReactElement; align?: "start" | "end" }>) {
	const [isOpen, setIsOpen] = useState(false);
	const { confirm, close } = useConfirmation(onConfirm, () => setIsOpen(false));

	return (
		<TitledPopover
			isAlert
			trigger={trigger}
			title={title}
			description={description}
			open={isOpen}
			onOpenChange={(next) => (next ? setIsOpen(true) : close())}
			align={align}
			onInteractOutside={(event) => {
				if (form.comment) event.preventDefault();
			}}
			className="w-96"
		>
			<ConfirmForm {...form} onConfirm={confirm} onClose={close}>
				{children}
			</ConfirmForm>
		</TitledPopover>
	);
}
