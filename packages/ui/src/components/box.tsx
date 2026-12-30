import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps, ElementType } from "react";

const TONES = {
	card: "bg-card text-card-foreground",
	plain: "",
	muted: "bg-muted/40",
} as const;

export function Box<T extends ElementType = "div">({
	as,
	tone = "card",
	divided = false,
	className,
	...props
}: Readonly<{ as?: T; tone?: keyof typeof TONES; divided?: boolean; className?: string }> &
	Omit<ComponentProps<T>, "as" | "tone" | "divided" | "className">) {
	const Element: ElementType = as ?? "div";
	return (
		<Element
			{...props}
			className={cn("rounded-lg border", TONES[tone], divided && "divide-y", className)}
		/>
	);
}
