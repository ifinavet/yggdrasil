"use client";

import { api } from "@workspace/backend/convex/api";
import { FORMER_MEMBER_RETENTION_YEARS } from "@workspace/shared/organization";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { cn } from "@workspace/ui/lib/utils";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronDown, UserRoundX } from "lucide-react";
import { useId, useState } from "react";
import { OnboardMemberForm } from "./onboard-member-form";

type FormerMember = FunctionReturnType<typeof api.users.organization.former.list>[number];
type FormerMembersProps = Readonly<{ domain: string | null }>;

export function FormerMembers(entry: FormerMembersProps) {
	const [open, setOpen] = useState(false);
	const listId = useId();
	return (
		<section className="grid gap-2">
			<Button
				variant="ghost"
				className="w-fit text-muted-foreground"
				aria-expanded={open}
				aria-controls={listId}
				onClick={() => setOpen(!open)}
			>
				<UserRoundX aria-hidden />
				Tidligere medlemmer
				<ChevronDown aria-hidden className={cn(open && "rotate-180")} />
			</Button>
			<div id={listId} hidden={!open} className="grid gap-2">
				{open && <FormerMemberList {...entry} />}
			</div>
		</section>
	);
}

function FormerMemberList(entry: FormerMembersProps) {
	const members = useQuery(api.users.organization.former.list, {});

	if (!members) {
		return (
			<LoadingRegion label="Laster tidligere medlemmer">
				<ListSkeleton rows={3} />
			</LoadingRegion>
		);
	}
	if (members.length === 0) {
		return <EmptyState>Ingen tidligere medlemmer.</EmptyState>;
	}

	return (
		<>
			<p className="max-w-prose text-sm text-pretty text-muted-foreground">
				Den som legges til igjen, får tilbake kontaktinfoen sin. Den slettes{" "}
				{FORMER_MEMBER_RETENTION_YEARS} år etter at personen ble fjernet.
			</p>
			<Box as="ul" isDivided>
				{members.map((member) => (
					<FormerMemberRow key={member._id} member={member} {...entry} />
				))}
			</Box>
		</>
	);
}

function FormerMemberRow({
	member,
	...entry
}: Readonly<{ member: FormerMember }> & FormerMembersProps) {
	const [adding, setAdding] = useState(false);
	const { firstName, lastName, workspaceEmail, uioEmail = "", group, removedAt } = member;
	const name = `${firstName} ${lastName}`;

	if (adding) {
		return (
			<li className="p-4">
				<OnboardMemberForm
					{...entry}
					prefill={{ firstName, lastName, workspaceEmail, uioEmail, group }}
					onClose={() => setAdding(false)}
				/>
			</li>
		);
	}

	return (
		<li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
			<div className="min-w-0 text-sm text-muted-foreground">
				<p className="font-medium wrap-anywhere text-foreground">{name}</p>
				<p>
					{group && `${group}, `}fjernet{" "}
					{formatOsloDate(removedAt, DATE_PATTERNS.shortDateWithYear)}
				</p>
			</div>
			<Button
				variant="outline"
				size="sm"
				aria-label={`Legg til ${name} igjen`}
				onClick={() => setAdding(true)}
			>
				Legg til igjen
			</Button>
		</li>
	);
}
