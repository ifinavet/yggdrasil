"use client";

import { ActionButton } from "@workspace/ui/components/action-button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { SearchField } from "@workspace/ui/components/search-field";
import { copyText } from "@workspace/ui/lib/copy-text";
import { Copy } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { Viewer } from "./member-details";
import { MemberList } from "./member-list";
import { filterMembers } from "./members";
import { buildMembersTable } from "./members-table";
import { type PreloadedMembers, useMembers } from "./use-members";

const MEMBER: Viewer = { isAdmin: false, isSuperAdmin: false };

export default function Internals({
	preloadedMembers,
	viewer = MEMBER,
	action,
	notices,
	entry,
	footer,
}: Readonly<{
	preloadedMembers: PreloadedMembers;
	viewer?: Viewer;
	action?: ReactNode;
	notices?: ReactNode;
	entry?: ReactNode;
	footer?: ReactNode;
}>) {
	const members = useMembers(preloadedMembers);
	const [search, setSearch] = useState("");
	const [openId, setOpenId] = useState<string>();

	const matches = new Set(filterMembers(members, search));
	const visibleMembers = members.filter((member) => matches.has(member) || member._id === openId);

	const copyLabel = `Kopier ${visibleMembers.length} som tabell`;

	return (
		<div id="interne" className="ph-no-capture flex scroll-m-20 flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-3 max-sm:contents">
				<div className="flex items-center gap-1 max-sm:w-full">
					<SearchField
						value={search}
						onChange={(next) => {
							setSearch(next);
							setOpenId(undefined);
						}}
						placeholder="Søk etter navn eller gruppe"
						className="max-sm:flex-1 sm:w-96 max-sm:[&_kbd]:hidden"
					/>
					<ActionButton
						hint={copyLabel}
						aria-label={copyLabel}
						variant="ghost"
						size="icon"
						className="text-muted-foreground"
						disabled={visibleMembers.length === 0}
						onClick={() => copyText(buildMembersTable(visibleMembers), "Tabellen er kopiert")}
					>
						<Copy aria-hidden />
					</ActionButton>
				</div>
				{action && <div className="max-sm:order-1 max-sm:grid">{action}</div>}
			</div>
			{!search.trim() && notices}
			<div className="grid grid-cols-1 gap-5 max-sm:order-2">
				{entry}
				<MemberList
					members={visibleMembers}
					viewer={viewer}
					openId={openId}
					onOpenChange={setOpenId}
				/>
				{visibleMembers.length === 0 && (
					<EmptyState>Fant ingen medlemmer som passer søket.</EmptyState>
				)}
				{footer}
			</div>
		</div>
	);
}
