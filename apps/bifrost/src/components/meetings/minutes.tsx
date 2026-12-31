"use client";

import { api } from "@workspace/backend/convex/api";
import { renderMarkdown } from "@workspace/shared/markdown";
import { Box } from "@workspace/ui/components/box";
import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useAction } from "convex/react";
import { useEffect, useState } from "react";
import { isEditable } from "./inline-fields";
import type { MeetingDetails } from "./meeting-details";
import { MinutesSkeleton } from "./meeting-skeleton";

const isChromium = () => "userAgentData" in navigator;

function MinutesText({ id }: Readonly<{ id: string }>) {
	const readMinutes = useAction(api.boardMeetings.actions.readMinutes);
	const [text, setText] = useState<string>();
	const { error, run } = useAsyncAction();

	useEffect(() => {
		void run(() => readMinutes({ id }), setText);
	}, [run, readMinutes, id]);

	if (error)
		return (
			<Box as="p" className="p-4 text-sm">
				Dokumentet kan ikke vises her. Åpne det i Google Docs.
			</Box>
		);
	if (text === undefined) {
		return (
			<LoadingRegion label="Laster referatet">
				<MinutesSkeleton />
			</LoadingRegion>
		);
	}
	return (
		<Box
			as={SafeHtml}
			html={renderMarkdown(text)}
			className="prose dark:prose-invert max-w-none p-4 wrap-anywhere sm:p-6"
		/>
	);
}

export function Minutes({
	id,
	docUrl,
	status,
}: Readonly<{ id: string } & Pick<MeetingDetails["meeting"], "docUrl" | "status">>) {
	if (!docUrl)
		return (
			<Box as="p" className="p-4 text-sm">
				{isEditable({ status })
					? "Navet Bot lager sakslisten når innkallingen sendes."
					: "Møtet har ikke noe dokument."}
			</Box>
		);
	if (!isChromium()) return <MinutesText key={id} id={id} />;
	return (
		<div className="grid gap-2">
			<iframe
				src={docUrl}
				title="Saksliste og referat"
				className="h-[calc(100svh-12rem)] min-h-120 w-full rounded-lg border"
			/>
			<p className="text-sm text-muted-foreground">
				Får du ikke redigert her? Åpne dokumentet i Google Docs.
			</p>
		</div>
	);
}
