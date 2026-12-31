import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps, ElementType } from "react";

const BOX_TONES = {
	card: "bg-card text-card-foreground",
	plain: "",
	muted: "bg-muted/40",
} as const;

export function Box<T extends ElementType = "div">({
	as,
	tone = "card",
	isDivided = false,
	className,
	...props
}: Readonly<{ as?: T; tone?: keyof typeof BOX_TONES; isDivided?: boolean; className?: string }> &
	Omit<ComponentProps<T>, "as" | "tone" | "divided" | "className">) {
	const Element: ElementType = as ?? "div";
	return (
		<Element
			{...props}
			className={cn("rounded-lg border", BOX_TONES[tone], isDivided && "divide-y", className)}
		/>
	);
}
