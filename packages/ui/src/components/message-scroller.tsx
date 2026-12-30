"use client";

import { MessageScroller as Scroller, useMessageScroller } from "@shadcn/react/message-scroller";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { ArrowDownIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

export function MessageScroller({
	label,
	buttonLabel,
	className,
	children,
}: Readonly<{ label: string; buttonLabel: string; className?: string; children: ReactNode }>) {
	return (
		<Scroller.Provider>
			<Scroller.Root className="relative min-h-0 flex-1 overflow-hidden">
				<Scroller.Viewport
					aria-label={label}
					className="size-full overflow-y-auto overscroll-contain contain-content [scrollbar-width:thin] data-pending-scroll:invisible"
				>
					<Scroller.Content className={cn("flex min-h-full flex-col gap-8 pb-4", className)}>
						{children}
					</Scroller.Content>
				</Scroller.Viewport>
				<Scroller.Button
					direction="end"
					aria-label={buttonLabel}
					className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full transition-[translate,scale,opacity] duration-200 data-[active=false]:pointer-events-none data-[active=false]:translate-y-full data-[active=false]:scale-95 data-[active=false]:opacity-0 motion-reduce:transition-none dark:bg-background dark:text-foreground"
					render={<Button variant="outline" size="icon" />}
				>
					<ArrowDownIcon />
				</Scroller.Button>
			</Scroller.Root>
		</Scroller.Provider>
	);
}

export function MessageScrollerItem(props: ComponentProps<typeof Scroller.Item>) {
	return <Scroller.Item className="min-w-0 shrink-0" {...props} />;
}

export { useMessageScroller };
