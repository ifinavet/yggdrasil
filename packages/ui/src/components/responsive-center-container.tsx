import { cn } from "@workspace/ui/lib/utils";

export default function ResponsiveCenterContainer({
	children,
	className,
}: Readonly<{
	children: React.ReactNode;
	className?: string;
}>) {
	return (
		<div
			className={cn(
				className,
				"wrap-break-word mx-6 min-w-0 max-w-5xl whitespace-normal text-balance lg:mx-auto",
			)}
		>
			{children}
		</div>
	);
}