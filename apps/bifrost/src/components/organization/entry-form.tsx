"use client";

import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { type ReactNode, useEffect, useId, useRef } from "react";

export function EntryForm({
	title,
	description,
	submitLabel = "Legg til",
	isSubmitting,
	onSubmit,
	onClose,
	className,
	children,
}: Readonly<{
	title: string;
	description?: string;
	submitLabel?: string;
	isSubmitting: boolean;
	onSubmit: () => unknown;
	onClose: () => void;
	className?: string;
	children: ReactNode;
}>) {
	const titleId = useId();
	const formRef = useRef<HTMLFormElement>(null);

	useEffect(() => {
		formRef.current?.querySelector<HTMLElement>("input, [role=combobox]")?.focus();
	}, []);

	return (
		<form
			ref={formRef}
			noValidate
			autoComplete="off"
			spellCheck={false}
			aria-labelledby={titleId}
			className={cn("grid scroll-m-20 gap-4 max-sm:[&_[data-slot=input]]:h-11", className)}
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				onSubmit();
			}}
		>
			<div>
				<h3 id={titleId} className="font-medium">
					{title}
				</h3>
				{description && (
					<p className="mt-1 max-w-prose text-sm text-pretty text-muted-foreground">
						{description}
					</p>
				)}
			</div>
			{children}
			<div className="flex gap-2 max-sm:[&>*]:h-11 max-sm:[&>*]:flex-1">
				<Button type="submit" disabled={isSubmitting}>
					{submitLabel}
				</Button>
				<Button type="button" variant="ghost" onClick={onClose}>
					Avbryt
				</Button>
			</div>
		</form>
	);
}
