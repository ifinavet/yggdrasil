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
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { useSearchState } from "@/hooks/use-search-state";
import { PageSkeleton } from "../common/page-skeleton";
import { AddBoardMember } from "./board-members/add-board-member";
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

const AdmissionsDashboard = dynamic(
	() => import("../admissions/dashboard").then((module) => module.AdmissionsDashboard),
	{ loading: () => <PageSkeleton label="Laster opptaket" /> },
);

type EntryKind = "member" | "boardMember" | "position" | "group";

const ENTRY_TABS: Record<EntryKind, string> = {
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
	const search = useSearchState();
	const [entry, setEntry] = useState<EntryKind>();
	const pendingEntry = useRef<EntryKind>(undefined);
	const addButton = useRef<HTMLButtonElement>(null);
	const setTab = (value: string) => search.replace({ tab: value === "members" ? null : value });
	const openEntry = (next: EntryKind) => {
		setTab(ENTRY_TABS[next]);
		setEntry(next);
	};
	const markPendingEntry = (next: EntryKind) => {
		pendingEntry.current = next;
	};
	const closeEntry = () => {
		setEntry(undefined);
		addButton.current?.focus();
	};

	const tabs = [
		{ value: "members", label: "Medlemmer" },
		{ value: "admissions", label: "Opptak" },
		...(isSuperAdmin ? [{ value: "positions", label: "Verv" }] : []),
		{ value: "groups", label: "Grupper" },
		{ value: "sponsor", label: "Partner" },
	];
	const tab = tabs.find(({ value }) => value === search.get("tab"))?.value ?? "members";

	return (
		<OrganizationGuide
			preloadedInternals={preloadedMembers.internals}
			preloadedAccess={preloadedAccess}
			isSuperAdmin={isSuperAdmin}
		>
			<PageTitle>
				{tab === "members" && <GuideReplay />}
				{tab !== "admissions" && (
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
								openEntry(pendingEntry.current);
								pendingEntry.current = undefined;
							}}
						>
							<DropdownMenuItem onSelect={() => markPendingEntry("member")}>
								<UserPlus aria-hidden />
								Nytt medlem
							</DropdownMenuItem>
							{isSuperAdmin && (
								<>
									<DropdownMenuItem onSelect={() => markPendingEntry("boardMember")}>
										<Award aria-hidden />
										Nytt styremedlem
									</DropdownMenuItem>
									<DropdownMenuItem onSelect={() => markPendingEntry("position")}>
										<BadgeCheck aria-hidden />
										Nytt verv
									</DropdownMenuItem>
								</>
							)}
							<DropdownMenuItem onSelect={() => markPendingEntry("group")}>
								<Users aria-hidden />
								Ny arbeidsgruppe
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				)}
			</PageTitle>
			<Tabs value={tab} onValueChange={setTab} className="gap-4">
				<TabsList variant="underline" className="w-full max-sm:justify-between max-sm:gap-0">
					{tabs.map(({ value, label }) => (
						<TabsTrigger key={value} value={value} className="max-sm:px-1 max-[22rem]:text-xs">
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
							isAdding={entry === "position"}
							onAddingChange={(adding) => (adding ? openEntry("position") : closeEntry())}
						/>
					</TabsContent>
				)}
				<TabsContent value="admissions">
					<AdmissionsDashboard />
				</TabsContent>
				<TabsContent value="groups">
					<InternalGroups
						members={members}
						adding={entry === "group"}
						onAddingChange={(adding) => (adding ? openEntry("group") : closeEntry())}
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
