"use client";

import { TEXT_BLANK } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { copyText } from "@workspace/ui/lib/copy-text";
import { CopyIcon } from "lucide-react";

function WithMarkedBlanks({ text }: Readonly<{ text: string }>) {
	const parts = text.split(TEXT_BLANK).map((part, index) => ({ id: index, part }));
	return parts.map(({ id, part }) =>
		TEXT_BLANK.test(part) ? (
			<mark key={id} className="rounded-sm bg-warning-surface px-1 text-warning-surface-foreground">
				{part}
			</mark>
		) : (
			part
		),
	);
}

export function MailDraft({ text }: Readonly<{ text: string }>) {
	const [firstLine = "", ...lines] = text.split("\n");
	const subject = firstLine.replace(/^\w+:/, "").trim();
	const body = lines.join("\n").trim();
	return (
		<Box as="section" aria-label="Mail" className="overflow-hidden text-sm wrap-anywhere">
			<header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-3">
				<div className="min-w-0">
					<p className="text-xs text-muted-foreground">Emne</p>
					<p className="font-medium">
						<WithMarkedBlanks text={subject} />
					</p>
				</div>
				<div className="flex flex-wrap gap-2">
					<Button variant="ghost" size="sm" onClick={() => copyText(subject, "Emnet er kopiert")}>
						Kopier emne
					</Button>
					<Button variant="outline" size="sm" onClick={() => copyText(body, "Mailen er kopiert")}>
						<CopyIcon />
						Kopier mail
					</Button>
				</div>
			</header>
			<p className="px-4 py-4 leading-relaxed whitespace-pre-wrap">
				<WithMarkedBlanks text={body} />
			</p>
		</Box>
	);
}
