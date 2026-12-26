import { cn } from "@workspace/ui/lib/utils";

export default function ContainerCard({
	children,
	className,
}: Readonly<{
	children: React.ReactNode;
	className?: string;
}>) {
	return (
		<div
			className={cn(
				"flex flex-col gap-4 rounded-xl bg-zinc-100 px-10 py-8 text-balance wrap-break-word whitespace-normal md:px-12 dark:bg-zinc-800",
				className,
			)}
		>
			{children}
		</div>
	);
}
