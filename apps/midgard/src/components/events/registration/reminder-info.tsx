"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { renderMarkdown } from "@workspace/shared/markdown";
import { Note } from "@workspace/ui/components/note";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { cn } from "@workspace/ui/lib/utils";
import { useQuery } from "convex/react";
import { Info } from "lucide-react";

export default function ReminderInfo({
	className,
	eventId,
}: Readonly<{
	className?: string;
	eventId: Id<"events">;
}>) {
	const reminderText = useQuery(api.events.reminders.queries.getOwnReminderInfo, {
		eventIdentifier: eventId,
	});

	if (!reminderText) return null;

	return (
		<Note
			icon={<Info aria-hidden className="mt-1 size-5 shrink-0" />}
			className={cn("rounded-xl p-6 text-base", className)}
		>
			<div className="flex flex-col gap-2">
				<p className="text-lg font-semibold">Viktig info</p>
				<SafeHtml
					html={renderMarkdown(reminderText)}
					className="prose max-w-none text-inherit [&_*]:text-inherit"
				/>
			</div>
		</Note>
	);
}
