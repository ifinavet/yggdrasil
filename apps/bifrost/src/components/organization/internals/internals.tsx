"use client";

import { Button } from "@workspace/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { SearchField } from "@workspace/ui/components/search-field";
import { Copy, Ellipsis } from "lucide-react";
import { type ReactNode, useState } from "react";
import { copyText } from "./detail-row";
import { MemberList } from "./member-list";
import { MemberSheet, type Viewer } from "./member-sheet";
import { filterMembers, groupNames } from "./members";
import { membersTable } from "./members-table";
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
	const [sheetOpen, setSheetOpen] = useState(false);

	const found = filterMembers(members, search);

	return (
		<div id="interne" className="ph-no-capture flex scroll-m-20 flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-3 max-sm:contents">
				<div className="flex items-center gap-1 max-sm:w-full">
					<SearchField
						value={search}
						onChange={setSearch}
						placeholder="Søk etter navn eller gruppe"
						className="max-sm:h-11 max-sm:flex-1 sm:w-96 max-sm:[&_input]:text-base max-sm:[&_kbd]:hidden"
					/>
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								variant="ghost"
								size="icon"
								aria-label="Flere valg"
								className="text-muted-foreground max-sm:size-11"
							>
								<Ellipsis aria-hidden />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="start" className="[&>*]:min-h-10">
							<DropdownMenuItem
								disabled={found.length === 0}
								onSelect={() => copyText("Tabellen", membersTable(found))}
							>
								<Copy aria-hidden />
								Kopier {found.length} som tabell
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
				{action && <div className="max-sm:order-1 max-sm:grid">{action}</div>}
			</div>
			{!search.trim() && notices}
			<div className="grid gap-5 max-sm:order-2">
				{entry}
				<MemberList
					members={found}
					isAdmin={viewer.isAdmin}
					onOpen={(member) => {
						setOpenId(member._id);
						setSheetOpen(true);
					}}
				/>
				{found.length === 0 && (
					<p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
						Fant ingen medlemmer som passer søket.
					</p>
				)}
				{footer}
			</div>
			<MemberSheet
				member={members.find(({ _id }) => _id === openId)}
				open={sheetOpen}
				onClose={() => setSheetOpen(false)}
				viewer={viewer}
				groups={groupNames(members)}
			/>
		</div>
	);
}
