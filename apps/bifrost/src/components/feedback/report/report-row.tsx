"use client";

import { SegmentStrip } from "@workspace/ui/components/segment-strip";
import type { ReportRowContent } from "@workspace/ui/lib/report-rows";
import { cn } from "@workspace/ui/lib/utils";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

export function ReportRow({
	icon: Icon,
	row: { name, value, unit, segments },
	preview,
	onOpen,
	children,
}: Readonly<{
	icon: LucideIcon;
	row: ReportRowContent;
	preview?: string;
	onOpen: () => void;
	children: ReactNode;
}>) {
	const [isOpen, setOpen] = useState(false);
	const id = useId();
	return (
		<li>
			<button
				type="button"
				aria-expanded={isOpen}
				aria-controls={id}
				onClick={() => {
					if (!isOpen) onOpen();
					setOpen(!isOpen);
				}}
				className="-mx-2 grid min-h-14 w-[calc(100%+1rem)] cursor-pointer grid-cols-[1.25rem_minmax(0,1fr)_auto_1rem] items-center gap-x-4 gap-y-2 rounded-md px-2 py-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:grid-cols-[1.25rem_10rem_minmax(0,1fr)_6rem_1rem]"
			>
				<Icon aria-hidden className="size-5 text-muted-foreground" />
				<span className={cn("text-sm wrap-anywhere", !isOpen && "line-clamp-2")}>{name}</span>
				<span className="min-w-0 max-sm:order-last max-sm:col-span-3 max-sm:col-start-2">
					{preview === undefined ? (
						<SegmentStrip segments={segments} />
					) : (
						<span className="block truncate text-sm text-muted-foreground">{preview}</span>
					)}
				</span>
				<span className="text-right whitespace-nowrap tabular-nums">
					<b className="text-xl font-semibold">{value}</b>
					{unit && <span className="text-sm text-muted-foreground"> {unit}</span>}
				</span>
				<ChevronRight
					aria-hidden
					className={cn(
						"size-4 text-muted-foreground transition-transform duration-200 ease-out",
						isOpen && "rotate-90",
					)}
				/>
			</button>
			{isOpen && (
				<div id={id} className="grid gap-6 pt-2 pb-6 sm:pl-9">
					{children}
				</div>
			)}
		</li>
	);
}
