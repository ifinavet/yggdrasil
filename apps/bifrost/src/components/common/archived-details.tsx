import { Note } from "@workspace/ui/components/note";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import type { ReactNode } from "react";

export function ArchivedDetails({
	note,
	title,
	children,
}: Readonly<{ note: string; title: string; children: ReactNode }>) {
	return (
		<div className="mt-4 grid max-w-2xl gap-4">
			<Note tone="neutral">Hentet fra Navets arkiv. {note}</Note>
			<Panel title={title}>
				<PanelBody>
					<dl>{children}</dl>
				</PanelBody>
			</Panel>
		</div>
	);
}
