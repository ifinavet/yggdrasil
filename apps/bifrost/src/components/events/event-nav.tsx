"use client";

import { api } from "@workspace/backend/convex/api";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { useQuery } from "convex/react";
import { Building, ChartPie, FileText, type LucideIcon, Pencil, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";
import { IconLink } from "@/components/common/icon-link";
import { EventGuideHint } from "./guide";

type EventLinkProps = Readonly<{ identifier: string }>;

function NavTab({
	icon: Icon,
	label,
	href,
	isActive,
	...props
}: Readonly<{ icon: LucideIcon; label: string; isActive: boolean }> &
	Omit<ComponentProps<typeof Link>, "children">) {
	return (
		<Button
			asChild
			variant="ghost"
			size="sm"
			className={cn(
				"font-normal text-muted-foreground max-sm:px-2.5",
				isActive && "bg-muted font-medium text-foreground",
			)}
		>
			<Link href={href} aria-current={isActive ? "page" : undefined} {...props}>
				<Icon aria-hidden className="max-[360px]:hidden" />
				{label}
			</Link>
		</Button>
	);
}

export function EventNav({ identifier }: EventLinkProps) {
	const path = `/events/${identifier}`;
	const page = usePathname().split("/")[3];
	return (
		<nav aria-label="Arrangementet" className="flex max-w-full min-w-0 gap-1 overflow-x-auto">
			<NavTab icon={Pencil} label="Arrangementet" href={path} isActive={page === undefined} />
			<EventGuideHint step="registrations">
				<NavTab
					icon={Users}
					label="Påmeldte"
					href={`${path}/registrations`}
					isActive={page === "registrations"}
				/>
			</EventGuideHint>
			<EventGuideHint step="report">
				<NavTab
					icon={ChartPie}
					label="Rapport"
					href={`${path}/report`}
					isActive={page === "report"}
				/>
			</EventGuideHint>
		</nav>
	);
}

export function EventLinks({
	identifier,
	className,
}: EventLinkProps & Readonly<{ className?: string }>) {
	const links = useQuery(api.events.queries.getLinks, { identifier });
	return (
		<div className={cn("flex items-center", className)}>
			{links?.applicationId && (
				<IconLink
					icon={FileText}
					label="Søknad"
					href={`/semesterplan/soknad/${links.applicationId}`}
				/>
			)}
			{links?.companyId && (
				<IconLink icon={Building} label="Bedriftsprofil" href={`/companies/${links.companyId}`} />
			)}
		</div>
	);
}
