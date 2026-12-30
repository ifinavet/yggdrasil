"use client";

import type { api } from "@workspace/backend/convex/api";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { Heading } from "@workspace/ui/components/title";
import { type Preloaded, usePreloadedQuery } from "convex/react";
import { Award, BadgeCheck, Plus, UserPlus, Users } from "lucide-react";
import { useRef, useState } from "react";
import { AddBoardMember } from "./board-members/add-boardmember";
import { BoardPositions } from "./board-positions";
import { GuideHint, GuideReplay, OrganizationGuide } from "./guide";
import { InternalGroups } from "./internal-groups";
import { AccessList, CheckNowButton } from "./internals/access/access-list";
import { FormerMembers } from "./internals/former-members";
import Internals from "./internals/internals";
import { OnboardMemberForm } from "./internals/onboard-member-form";
import { type PreloadedMembers, useMembers } from "./internals/use-members";
import UpdateMainSponsor from "./main-sponsor/update-main-sponsor";
import { PageTitle } from "./page-title";

type Entry = "member" | "boardMember" | "position" | "group";

const ENTRY_TABS: Record<Entry, string> = {
	member: "members",
	boardMember: "members",
	position: "positions",
	group: "groups",
};

export function OrganizationAdmin({
	preloadedMembers,
	preloadedAccess,
	preloadedMainSponsor,
	isSuperAdmin,
}: Readonly<{
	preloadedMembers: PreloadedMembers;
	preloadedAccess: Preloaded<typeof api.iam.queries.overview>;
	preloadedMainSponsor: Preloaded<typeof api.companies.queries.getMainSponsor>;
	isSuperAdmin: boolean;
}>) {
	const access = usePreloadedQuery(preloadedAccess);
	const members = useMembers(preloadedMembers);
	const [tab, setTab] = useState<string>("members");
	const [entry, setEntry] = useState<Entry>();
	const pendingEntry = useRef<Entry>(undefined);
	const addButton = useRef<HTMLButtonElement>(null);
	const add = (next: Entry) => {
		setTab(ENTRY_TABS[next]);
		setEntry(next);
	};
	const choose = (next: Entry) => {
		pendingEntry.current = next;
	};
	const closeEntry = () => {
		setEntry(undefined);
		addButton.current?.focus();
	};

	const tabs = [
		{ value: "members", label: "Medlemmer" },
		...(isSuperAdmin ? [{ value: "positions", label: "Verv" }] : []),
		{ value: "groups", label: "Grupper" },
		{ value: "sponsor", label: "Partner" },
	];

	return (
		<OrganizationGuide
			preloadedInternals={preloadedMembers.internals}
			preloadedAccess={preloadedAccess}
			isSuperAdmin={isSuperAdmin}
		>
			<PageTitle>
				{tab === "members" && <GuideReplay />}
				<DropdownMenu>
					<GuideHint step="board">
						<span>
							<GuideHint step="add">
								<span>
									<DropdownMenuTrigger asChild>
										<Button ref={addButton}>
											<Plus aria-hidden />
											Legg til
										</Button>
									</DropdownMenuTrigger>
								</span>
							</GuideHint>
						</span>
					</GuideHint>
					<DropdownMenuContent
						align="end"
						className="[&>*]:min-h-10"
						onCloseAutoFocus={(event) => {
							if (!pendingEntry.current) return;
							event.preventDefault();
							add(pendingEntry.current);
							pendingEntry.current = undefined;
						}}
					>
						<DropdownMenuItem onSelect={() => choose("member")}>
							<UserPlus aria-hidden />
							Nytt medlem
						</DropdownMenuItem>
						{isSuperAdmin && (
							<>
								<DropdownMenuItem onSelect={() => choose("boardMember")}>
									<Award aria-hidden />
									Nytt styremedlem
								</DropdownMenuItem>
								<DropdownMenuItem onSelect={() => choose("position")}>
									<BadgeCheck aria-hidden />
									Nytt verv
								</DropdownMenuItem>
							</>
						)}
						<DropdownMenuItem onSelect={() => choose("group")}>
							<Users aria-hidden />
							Ny arbeidsgruppe
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</PageTitle>
			<Tabs value={tab} onValueChange={setTab} className="gap-4">
				<TabsList
					variant="underline"
					className="w-full max-sm:grid max-sm:auto-cols-fr max-sm:grid-flow-col"
				>
					{tabs.map(({ value, label }) => (
						<TabsTrigger key={value} value={value} className="max-sm:px-1">
							{label}
						</TabsTrigger>
					))}
				</TabsList>
				<TabsContent value="members">
					<Internals
						preloadedMembers={preloadedMembers}
						viewer={{ isAdmin: true, isSuperAdmin }}
						action={<CheckNowButton disabled={!access.google && !access.slack} />}
						notices={<AccessList overview={access} />}
						entry={
							(entry === "member" || entry === "boardMember") && (
								<Box className="p-4">
									{entry === "member" ? (
										<OnboardMemberForm domain={access.domain} onClose={closeEntry} />
									) : (
										<AddBoardMember members={members} onClose={closeEntry} />
									)}
								</Box>
							)
						}
						footer={<FormerMembers domain={access.domain} />}
					/>
				</TabsContent>
				{isSuperAdmin && (
					<TabsContent value="positions">
						<BoardPositions
							members={members}
							adding={entry === "position"}
							onAddingChange={(adding) => (adding ? add("position") : closeEntry())}
						/>
					</TabsContent>
				)}
				<TabsContent value="groups">
					<InternalGroups
						members={members}
						adding={entry === "group"}
						onAddingChange={(adding) => (adding ? add("group") : closeEntry())}
					/>
				</TabsContent>
				<TabsContent value="sponsor" className="grid gap-4">
					<Heading as="h3" size="xl">
						Hovedsamarbeidspartner
					</Heading>
					<UpdateMainSponsor preloadedMainSponsor={preloadedMainSponsor} />
				</TabsContent>
			</Tabs>
		</OrganizationGuide>
	);
}
