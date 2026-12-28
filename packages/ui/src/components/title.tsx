import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps, ReactNode } from "react";

export function Title({
	children,
	className,
}: Readonly<{ children: ReactNode; className?: string }>) {
	return (
		<h1
			className={cn(
				className,
				"mb-4 scroll-m-20 text-balance border-primary border-b-2 pb-2 text-center font-extrabold text-4xl text-primary tracking-tight md:text-5xl dark:border-primary-foreground",
			)}
		>
			{children}
		</h1>
	);
}
const HEADING_SIZES = {
	lg: "text-lg",
	xl: "text-xl",
	"2xl": "text-2xl",
	"3xl": "text-3xl",
	"4xl": "text-4xl",
};

export function Heading({
	as: Tag = "h2",
	size = "2xl",
	underline,
	className,
	...props
}: ComponentProps<"h2"> & {
	as?: "h1" | "h2" | "h3" | "h4";
	size?: keyof typeof HEADING_SIZES;
	underline?: boolean;
}) {
	return (
		<Tag
			className={cn(
				"scroll-m-20 text-balance font-semibold tracking-tight",
				HEADING_SIZES[size],
				underline && "border-b pb-2",
				className,
			)}
			{...props}
		/>
	);
}
