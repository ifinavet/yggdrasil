import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps } from "react";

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

export function Title({
	underline = true,
	className,
	...props
}: Readonly<Omit<ComponentProps<typeof Heading>, "as" | "size">>) {
	return (
		<Heading
			as="h1"
			size="4xl"
			underline={underline}
			className={cn(
				"mb-4 text-center font-extrabold text-primary md:text-5xl",
				underline && "border-primary border-b-2 dark:border-primary-foreground",
				className,
			)}
			{...props}
		/>
	);
}
