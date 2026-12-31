"use client";

import { Button } from "@workspace/ui/components/button";
import { ConfirmBox } from "@workspace/ui/components/confirm-box";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { type ComponentProps, type ReactNode, useState } from "react";
import { toast } from "sonner";

export function RegistrationBox({
	buttonLabel,
	buttonClassName,
	description,
	disabled,
	draftNote,
	failureMessage,
	onOpen,
	onSubmit,
	...box
}: Pick<ComponentProps<typeof ConfirmBox>, "title" | "confirmLabel" | "children"> &
	Readonly<{
		buttonLabel: string;
		buttonClassName?: string;
		description?: ReactNode;
		disabled?: boolean;
		draftNote?: string;
		failureMessage: string;
		onOpen?: () => void;
		onSubmit: () => Promise<unknown>;
	}>) {
	const [isOpen, setIsOpen] = useState(false);
	const { pending, run } = useAsyncAction(() => toast.error(failureMessage));

	const toggle = () => {
		if (!isOpen) onOpen?.();
		setIsOpen(!isOpen);
	};

	return (
		<>
			<Button
				type="button"
				className={buttonClassName}
				aria-expanded={isOpen}
				disabled={disabled || pending}
				onClick={toggle}
			>
				{buttonLabel}
			</Button>
			{isOpen && (
				<ConfirmBox
					{...box}
					description={description}
					className="w-full max-w-2xl"
					onClose={() => setIsOpen(false)}
					onConfirm={() => run(onSubmit)}
				/>
			)}
			{!isOpen && draftNote && (
				<p role="status" className="text-center text-sm">
					{draftNote}
				</p>
			)}
		</>
	);
}
