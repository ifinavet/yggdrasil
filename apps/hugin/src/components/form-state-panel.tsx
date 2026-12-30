import { Heading } from "@workspace/ui/components/title";
import type { ReactNode } from "react";

export function FormStatePanel({
	icon,
	title,
	body,
	action,
	quiet,
}: Readonly<{
	icon?: ReactNode;
	title: string;
	body: string;
	action: ReactNode;
	quiet?: ReactNode;
}>) {
	return (
		<div className="pt-7">
			{icon && (
				<div className="mb-4 grid size-[46px] place-items-center rounded-xl bg-info-surface text-info-surface-foreground">
					{icon}
				</div>
			)}
			<Heading as="h1" size="xl" className="mb-2 text-primary">
				{title}
			</Heading>
			<p className="m-0 mb-5 text-sm text-foreground">{body}</p>
			{action}
			{quiet && (
				<span className="mt-4 block text-center text-caption text-muted-foreground">{quiet}</span>
			)}
		</div>
	);
}
