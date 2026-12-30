"use client";

import type { GatedFeature } from "@workspace/shared/feature-flags";
import {
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
} from "@workspace/ui/components/sidebar";
import { useFeatureEnabled } from "@workspace/ui/hooks/use-feature-enabled";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { listVisibleItems, type SidebarGroupKey } from "./sidebar-navigation";

export function SidebarContentGroup({
	title,
	items,
}: Readonly<{
	title: string;
	items: SidebarGroupKey;
}>) {
	const rootPathSegment = usePathname().split("/")[1];
	const enabled: Record<GatedFeature, boolean> = {
		assistant: useFeatureEnabled("assistant"),
		food: useFeatureEnabled("food"),
	};

	return (
		<SidebarGroup>
			<SidebarGroupLabel>{title}</SidebarGroupLabel>
			<SidebarGroupContent>
				<SidebarMenu>
					{listVisibleItems(items, enabled).map((item) => (
						<SidebarMenuItem key={item.title}>
							<SidebarMenuButton
								tooltip={item.title}
								asChild
								isActive={item.path === `/${rootPathSegment}`}
							>
								<Link href={item.path}>
									<item.icon />
									<span>{item.title}</span>
								</Link>
							</SidebarMenuButton>
						</SidebarMenuItem>
					))}
				</SidebarMenu>
			</SidebarGroupContent>
		</SidebarGroup>
	);
}
