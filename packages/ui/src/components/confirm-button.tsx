"use client";

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@workspace/ui/components/alert-dialog";
import type { ReactElement } from "react";

export function ConfirmButton({
	trigger,
	title,
	description,
	confirmLabel,
	cancelLabel = "Avbryt",
	disabled,
	onConfirm,
}: Readonly<{
	trigger: ReactElement;
	title: string;
	description: string;
	confirmLabel: string;
	cancelLabel?: string;
	disabled?: boolean;
	onConfirm: () => unknown;
}>) {
	return (
		<AlertDialog>
			<AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
					<AlertDialogDescription>{description}</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>{cancelLabel}</AlertDialogCancel>
					<AlertDialogAction disabled={disabled} onClick={() => onConfirm()}>
						{confirmLabel}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
