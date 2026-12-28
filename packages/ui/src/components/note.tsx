import { cn } from "@workspace/ui/lib/utils";
import { BadgeCheck, CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

export const NOTE_TONES = {
	info: "bg-info-surface text-info-surface-foreground",
	neutral: "bg-muted text-muted-foreground",
	ok: "bg-success-surface text-success-surface-foreground",
	warn: "bg-warning-surface text-warning-surface-foreground",
	bad: "bg-danger-surface text-danger-surface-foreground",
} as const;

const NOTE_ICONS = {
	info: Info,
	neutral: CircleCheck,
	ok: BadgeCheck,
	warn: TriangleAlert,
	bad: CircleAlert,
} as const;

export function Note({
	tone = "info",
	icon,
	action,
	role,
	id,
	className,
	children,
}: Readonly<{
	tone?: keyof typeof NOTE_TONES;
	icon?: ReactNode;
	action?: ReactNode;
	role?: "alert" | "status";
	id?: string;
	className?: string;
	children: ReactNode;
}>) {
	const Icon = NOTE_ICONS[tone];
	return (
		<div
			id={id}
			role={role}
			className={cn(
				"flex flex-wrap items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] leading-[1.45]",
				NOTE_TONES[tone],
				className,
			)}
		>
			<div className="flex min-w-0 flex-1 basis-48 items-start gap-2.5">
				{icon ?? <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />}
				<div className="wrap-anywhere min-w-0 flex-1">{children}</div>
			</div>
			{action && <div className="ml-auto flex max-w-full flex-wrap gap-2">{action}</div>}
		</div>
	);
}
