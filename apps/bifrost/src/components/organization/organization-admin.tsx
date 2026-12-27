"use client";

import type { api } from "@workspace/backend/convex/api";
import { Button } from "@workspace/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { type Preloaded, usePreloadedQuery } from "convex/react";
import { Award, Plus, UserPlus, Users } from "lucide-react";
import { useRef, useState } from "react";
import { AddBoardMember } from "./board-members/add-boardmember";
import { GuideHint, GuideReplay, OrganizationGuide } from "./guide";
import { InternalGroups } from "./internal-groups";
import { AccessList, CheckNowButton } from "./internals/access/access-list";
import { FormerMembers } from "./internals/former-members";
import Internals from "./internals/internals";
import { groupNames } from "./internals/members";
import { OnboardMemberForm } from "./internals/onboard-member-form";
import { type PreloadedMembers, useMembers } from "./internals/use-members";
import UpdateMainSponsor from "./main-sponsor/update-main-sponsor";
import { PageTitle } from "./page-title";

type Entry = "member" | "boardMember" | "group";

const ENTRY_CARD = "rounded-lg border bg-card p-4";

const TABS = [
	{ value: "members", label: "Medlemmer" },
	{ value: "groups", label: "Grupper" },
	{ value: "sponsor", label: "Partner" },
] as const;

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
	const chosen = useRef<Entry>(undefined);
	const addButton = useRef<HTMLButtonElement>(null);
	const groups = groupNames(members);
	const add = (next: Entry) => {
		setTab(next === "group" ? "groups" : "members");
		setEntry(next);
	};
	const choose = (next: Entry) => {
		chosen.current = next;
	};
	const closeEntry = () => {
		setEntry(undefined);
		addButton.current?.focus();
	};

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
										<Button ref={addButton} className="max-sm:h-10">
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
							if (!chosen.current) return;
							event.preventDefault();
							add(chosen.current);
							chosen.current = undefined;
						}}
					>
						<DropdownMenuItem onSelect={() => choose("member")}>
							<UserPlus aria-hidden />
							Nytt medlem
						</DropdownMenuItem>
						{isSuperAdmin && (
							<DropdownMenuItem onSelect={() => choose("boardMember")}>
								<Award aria-hidden />
								Nytt styremedlem
							</DropdownMenuItem>
						)}
						<DropdownMenuItem onSelect={() => choose("group")}>
							<Users aria-hidden />
							Ny arbeidsgruppe
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</PageTitle>
			<Tabs value={tab} onValueChange={setTab} className="gap-4">
				<TabsList variant="underline" className="w-full max-sm:grid max-sm:grid-cols-3">
					{TABS.map(({ value, label }) => (
						<TabsTrigger key={value} value={value} className="max-sm:min-h-11 max-sm:px-1">
							{label}
						</TabsTrigger>
					))}
				</TabsList>
				<TabsContent value="members">
					<Internals
						preloadedMembers={preloadedMembers}
						viewer={{ isAdmin: true, isSuperAdmin }}
						action={<CheckNowButton disabled={!access.google && !access.slack} />}
						notices={<AccessList overview={access} groups={groups} />}
						entry={
							(entry === "member" && (
								<OnboardMemberForm
									domain={access.domain}
									groups={groups}
									onClose={closeEntry}
									className={ENTRY_CARD}
								/>
							)) ||
							(entry === "boardMember" && (
								<AddBoardMember members={members} onClose={closeEntry} className={ENTRY_CARD} />
							))
						}
						footer={<FormerMembers domain={access.domain} groups={groups} />}
					/>
				</TabsContent>
				<TabsContent value="groups">
					<InternalGroups
						adding={entry === "group"}
						onAddingChange={(adding) => (adding ? add("group") : closeEntry())}
					/>
				</TabsContent>
				<TabsContent value="sponsor" className="grid gap-4">
					<h3 className="text-xl font-semibold tracking-tight">Hovedsamarbeidspartner</h3>
					<UpdateMainSponsor preloadedMainSponsor={preloadedMainSponsor} />
				</TabsContent>
			</Tabs>
		</OrganizationGuide>
	);
}
