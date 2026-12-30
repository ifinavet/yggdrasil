"use client";

import {
	AlertDialog,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog";
import {
	ConfirmForm,
	type ConfirmFormProps,
	type ConfirmText,
	useConfirmation,
} from "@workspace/ui/components/confirm-form";

export function ConfirmDialog({
	title,
	description,
	children,
	onConfirm,
	onClose,
	...form
}: ConfirmFormProps & ConfirmText & Readonly<{ onClose: () => void }>) {
	const { confirm, close } = useConfirmation(onConfirm, onClose);

	return (
		<AlertDialog open onOpenChange={(open) => !open && close()}>
			<AlertDialogContent>
				<ConfirmForm {...form} onConfirm={confirm} onClose={close}>
					<AlertDialogHeader>
						<AlertDialogTitle>{title}</AlertDialogTitle>
						<AlertDialogDescription>{description}</AlertDialogDescription>
					</AlertDialogHeader>
					{children}
				</ConfirmForm>
			</AlertDialogContent>
		</AlertDialog>
	);
}
