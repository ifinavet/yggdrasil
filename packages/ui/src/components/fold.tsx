import { Box } from "@workspace/ui/components/box";
import { cn } from "@workspace/ui/lib/utils";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

const FOLD_VARIANTS = {
	card: { root: "", summary: "min-h-11 gap-2 px-4 py-3 font-medium", content: "border-t" },
	inline: {
		root: "rounded-none border-0 text-muted-foreground text-sm",
		summary: "min-h-8 max-sm:min-h-11 w-fit gap-1.5 hover:text-foreground",
		content: "ml-5.5",
	},
} as const;

export function Fold({
	title,
	children,
	className,
	open,
	variant = "card",
}: Readonly<{
	title: ReactNode;
	children: ReactNode;
	className?: string;
	open?: boolean;
	variant?: keyof typeof FOLD_VARIANTS;
}>) {
	const { root, summary, content } = FOLD_VARIANTS[variant];
	return (
		<Box
			as="details"
			tone={variant === "card" ? "card" : "plain"}
			open={open}
			className={cn("group", root, className)}
		>
			<summary
				className={cn(
					"wrap-anywhere flex cursor-pointer list-none items-center [&::-webkit-details-marker]:hidden",
					summary,
				)}
			>
				<ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out [[open]>summary>&]:rotate-90" />
				{title}
			</summary>
			<div className={content}>{children}</div>
		</Box>
	);
}
