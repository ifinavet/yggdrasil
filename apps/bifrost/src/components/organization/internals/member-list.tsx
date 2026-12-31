"use client";

import { ACCESS_RIGHT_LABELS } from "@workspace/shared/constants";
import { formatPhone } from "@workspace/shared/organization/contact";
import { isBoardMember } from "@workspace/shared/organization/position";
import { Box } from "@workspace/ui/components/box";
import { cn } from "@workspace/ui/lib/utils";
import { ChevronDown, LockKeyhole } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { GuideHint } from "../guide";
import { MemberAvatar } from "./member-avatar";
import { MemberDetails, type Viewer } from "./member-details";
import { groupMembers, type Member, PENDING_TEXT } from "./members";

function MemberRow({
	member,
	viewer,
	isGuided,
	open,
	onOpenChange,
}: Readonly<{
	member: Member;
	viewer: Viewer;
	isGuided: boolean;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}>) {
	const detailsId = useId();
	const toggle = useRef<HTMLButtonElement>(null);
	const isInitiallyOpen = useRef(open);

	useEffect(() => {
		if (isInitiallyOpen.current) toggle.current?.focus();
	}, []);

	const { phone } = member.contact;
	const subtitle = member.pending ? PENDING_TEXT : isBoardMember(member) && member.position;
	const summary = (
		<div className="relative flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-muted/50 has-[button:focus-visible]:bg-muted/50">
			<button
				ref={toggle}
				type="button"
				aria-expanded={open}
				aria-controls={detailsId}
				onClick={() => onOpenChange(!open)}
				className="flex min-w-0 flex-1 items-center gap-3 text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
			>
				<MemberAvatar member={member} />
				<span className="grid min-w-0">
					<span className="font-medium wrap-anywhere sm:text-sm">
						{member.fullName}
						{!member.pending && member.isSelf && (
							<span className="text-muted-foreground"> (deg)</span>
						)}
					</span>
					{subtitle && (
						<span lang="nb" className="text-sm wrap-anywhere hyphens-auto text-muted-foreground">
							{subtitle}
						</span>
					)}
				</span>
			</button>
			{!open && (
				<>
					<a
						href={`mailto:${member.email}`}
						className="relative hidden w-64 truncate text-sm text-muted-foreground hover:underline lg:block"
					>
						{member.email}
					</a>
					{phone ? (
						<a
							href={`tel:${phone}`}
							aria-label={`Ring ${member.fullName}, ${formatPhone(phone)}`}
							className="relative -mr-2 inline-flex min-h-11 flex-none items-center justify-end px-2 whitespace-nowrap text-primary tabular-nums hover:underline sm:w-32 sm:text-sm dark:text-primary-text"
						>
							{formatPhone(phone)}
						</a>
					) : (
						<span className="flex-none text-right text-sm text-muted-foreground sm:w-30">
							Mangler nummer
						</span>
					)}
					{viewer.isAdmin && (
						<span className="hidden w-44 flex-none items-center gap-2 pl-4 text-sm text-muted-foreground capitalize md:flex">
							{!member.pending && (
								<>
									<LockKeyhole aria-hidden className="size-4 flex-none" />
									{member.role ? ACCESS_RIGHT_LABELS[member.role] : "Ingen"}
								</>
							)}
						</span>
					)}
				</>
			)}
			<ChevronDown
				aria-hidden
				className={cn(
					"pointer-events-none size-4 flex-none text-muted-foreground",
					open && "rotate-180",
				)}
			/>
		</div>
	);
	return (
		<li>
			{isGuided ? <GuideHint step="remove">{summary}</GuideHint> : summary}
			<div id={detailsId} hidden={!open}>
				{open && <MemberDetails member={member} viewer={viewer} />}
			</div>
		</li>
	);
}

export function MemberList({
	members,
	viewer,
	openId,
	onOpenChange,
}: Readonly<{
	members: readonly Member[];
	viewer: Viewer;
	openId: string | undefined;
	onOpenChange: (id: string | undefined) => void;
}>) {
	const sections = groupMembers(members);
	const isGuided = viewer.isAdmin
		? sections
				.flatMap((section) => section.members)
				.find((member) => !member.pending && !isBoardMember(member))
		: undefined;

	return sections.map((section) => (
		<section key={section.name} className="grid grid-cols-1 gap-2">
			<h3 className="flex gap-2 text-sm font-medium">
				{section.name}
				<span className="font-normal text-muted-foreground tabular-nums">
					{section.members.length}
				</span>
			</h3>
			<Box as="ul" isDivided className="overflow-clip">
				{section.members.map((member) => (
					<MemberRow
						key={member._id}
						member={member}
						viewer={viewer}
						isGuided={member._id === isGuided?._id}
						open={member._id === openId}
						onOpenChange={(open) => onOpenChange(open ? member._id : undefined)}
					/>
				))}
			</Box>
		</section>
	));
}
