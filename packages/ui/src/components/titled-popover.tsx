"use client";

import { Button } from "@workspace/ui/components/button";
import {
	ConfirmHeading,
	type ConfirmText,
	getConfirmLabels,
} from "@workspace/ui/components/confirm-form";
import {
	Popover,
	PopoverClose,
	PopoverContent,
	PopoverTrigger,
} from "@workspace/ui/components/popover";
import { cn } from "@workspace/ui/lib/utils";
import { X } from "lucide-react";
import { type ComponentProps, type ReactElement, useId } from "react";

export function TitledPopover({
	trigger,
	title,
	description,
	open,
	onOpenChange,
	isAlert = false,
	align = "end",
	className,
	children,
	...content
}: Partial<ConfirmText> &
	Readonly<{
		trigger: ReactElement;
		title: string;
		open?: boolean;
		onOpenChange?: (open: boolean) => void;
		isAlert?: boolean;
	}> &
	Pick<
		ComponentProps<typeof PopoverContent>,
		"align" | "className" | "children" | "onInteractOutside"
	>) {
	const id = useId();
	return (
		<Popover open={open} onOpenChange={onOpenChange}>
			<PopoverTrigger asChild>{trigger}</PopoverTrigger>
			<PopoverContent
				role={isAlert ? "alertdialog" : "dialog"}
				{...getConfirmLabels(id, description)}
				align={align}
				collisionPadding={12}
				className={cn(
					"grid max-h-(--radix-popover-content-available-height) w-120 max-w-[calc(100vw-1.5rem)] gap-4 overflow-y-auto",
					className,
				)}
				{...content}
			>
				<div className="flex items-start justify-between gap-2">
					<ConfirmHeading id={id} title={title} description={description} />
					{!isAlert && (
						<PopoverClose asChild>
							<Button size="icon-sm" variant="ghost" className="-mt-2 -mr-2" aria-label="Lukk">
								<X aria-hidden />
							</Button>
						</PopoverClose>
					)}
				</div>
				{children}
			</PopoverContent>
		</Popover>
	);
}
