"use client";

import { formatPhone } from "@workspace/shared/organization/contact";
import { LockKeyhole } from "lucide-react";
import { GuideHint } from "../guide";
import { MemberAvatar } from "./member-avatar";
import { groupMembers, isBoardMember, type Member, PENDING_TEXT } from "./members";

function MemberRow({
	member,
	showRole,
	guided,
	onOpen,
}: Readonly<{ member: Member; showRole: boolean; guided: boolean; onOpen: () => void }>) {
	const { phone } = member.contact;
	const subtitle = member.pending ? PENDING_TEXT : isBoardMember(member) && member.position;
	const row = (
		<li className="relative flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-muted/50 has-[button:focus-visible]:bg-muted/50">
			<button
				type="button"
				onClick={onOpen}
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
			{showRole && (
				<span className="hidden w-32 flex-none items-center gap-2 pl-4 text-sm text-muted-foreground capitalize md:flex">
					{!member.pending && (
						<>
							<LockKeyhole aria-hidden className="size-4 flex-none" />
							{member.role ?? "Ingen"}
						</>
					)}
				</span>
			)}
		</li>
	);
	return guided ? <GuideHint step="remove">{row}</GuideHint> : row;
}

export function MemberList({
	members,
	isAdmin,
	onOpen,
}: Readonly<{ members: readonly Member[]; isAdmin: boolean; onOpen: (member: Member) => void }>) {
	const sections = groupMembers(members);
	const guided = isAdmin
		? sections
				.flatMap((section) => section.members)
				.find((member) => !member.pending && !isBoardMember(member))
		: undefined;

	return sections.map((section) => (
		<section key={section.name} className="grid gap-2">
			<h3 className="flex gap-2 text-sm font-medium">
				{section.name}
				<span className="font-normal text-muted-foreground tabular-nums">
					{section.members.length}
				</span>
			</h3>
			<ul className="divide-y overflow-clip rounded-lg border bg-card">
				{section.members.map((member) => (
					<MemberRow
						key={member._id}
						member={member}
						showRole={isAdmin}
						guided={member._id === guided?._id}
						onOpen={() => onOpen(member)}
					/>
				))}
			</ul>
		</section>
	));
}
