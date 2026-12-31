"use client";

import { ActionButton } from "@workspace/ui/components/action-button";
import { copyText } from "@workspace/ui/lib/copy-text";
import { cn } from "@workspace/ui/lib/utils";
import { Copy, Pencil } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

const ACTION =
	"text-muted-foreground transition-opacity group-has-focus-visible/detail:opacity-100 group-hover/detail:opacity-100 [@media(hover:hover)]:opacity-0";

export function DetailRow({
	label,
	value,
	href,
	copyableText,
	icon,
	isMuted = false,
	className,
	renderEditor,
}: Readonly<{
	label: string;
	value?: string;
	href?: string;
	copyableText?: string;
	icon?: ReactNode;
	isMuted?: boolean;
	className?: string;
	renderEditor?: (close: () => void) => ReactNode;
}>) {
	const [isEditRequested, setEditRequested] = useState(false);
	const isEditing = isEditRequested && renderEditor !== undefined;
	const editButton = useRef<HTMLButtonElement>(null);
	const wasEditing = useRef(false);

	useEffect(() => {
		if (wasEditing.current && !isEditing) editButton.current?.focus();
		wasEditing.current = isEditing;
	}, [isEditing]);

	const text = "min-w-0 py-0.5 text-base wrap-anywhere sm:text-sm";

	return (
		<div className="group/detail flex min-h-14 items-center gap-1 py-2 max-sm:border-b max-sm:last:border-b-0 sm:items-start">
			<div className="grid min-w-0 flex-1 gap-0.5">
				<dt className="text-xs text-muted-foreground">{label}</dt>
				<dd className="flex min-w-0 items-center gap-2">
					{isEditing ? (
						renderEditor(() => setEditRequested(false))
					) : (
						<>
							{icon}
							{value && href ? (
								<a
									href={href}
									className={cn(
										text,
										"text-primary hover:underline",
										className,
									)}
								>
									{value}
								</a>
							) : (
								<span className={cn(text, (isMuted || !value) && "text-muted-foreground", className)}>
									{value || "Mangler"}
								</span>
							)}
						</>
					)}
				</dd>
			</div>
			{!isEditing && value && copyableText && (
				<ActionButton
					hint="Kopier"
					variant="ghost"
					size="icon-lg"
					className={ACTION}
					aria-label={`Kopier ${label.toLowerCase()}`}
					onClick={() => copyText(copyableText, `${label} er kopiert`)}
				>
					<Copy aria-hidden />
				</ActionButton>
			)}
			{!isEditing && renderEditor && (
				<ActionButton
					ref={editButton}
					hint="Rediger"
					variant="ghost"
					size="icon-lg"
					className={ACTION}
					aria-label={`Rediger ${label.toLowerCase()}`}
					onClick={() => setEditRequested(true)}
				>
					<Pencil aria-hidden />
				</ActionButton>
			)}
		</div>
	);
}
