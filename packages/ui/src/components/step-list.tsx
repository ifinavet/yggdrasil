import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function StepList({ children }: Readonly<{ children: ReactNode }>) {
	return <ol className="py-1">{children}</ol>;
}

export function Step({
	icon: Icon,
	title,
	children,
}: Readonly<{ icon: LucideIcon; title: ReactNode; children?: ReactNode }>) {
	return (
		<li className="group/step relative flex gap-2.5 pb-3 last:pb-1">
			<span
				aria-hidden
				className="absolute top-5 bottom-0 left-2 w-px -translate-x-1/2 bg-border group-last/step:hidden"
			/>
			<Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
			<div className="wrap-anywhere grid min-w-0 gap-1">
				<p>{title}</p>
				{children}
			</div>
		</li>
	);
}
