import { ASSISTANT_TITLE } from "@workspace/shared/constants";
import { FINANCE_PATH } from "@workspace/shared/constants/urls";
import type { GatedFeature } from "@workspace/shared/feature-flags";
import {
	BanknoteIcon,
	BookOpenIcon,
	BotIcon,
	BriefcaseIcon,
	BuildingIcon,
	CalendarIcon,
	CalendarRangeIcon,
	FileIcon,
	GitForkIcon,
	type LucideIcon,
	PresentationIcon,
	TrendingUpIcon,
	UsersIcon,
	UtensilsIcon,
} from "lucide-react";

export type SidebarItem = {
	title: string;
	icon: LucideIcon;
	path: string;
	feature?: GatedFeature;
};

export const sidebarNavigation = {
	main: [
		{
			title: "Arrangementer",
			icon: CalendarIcon,
			path: "/events",
		},
		{
			title: "Stillingsannonser",
			icon: BriefcaseIcon,
			path: "/job-listings",
		},
		{
			title: "Innsikt",
			icon: TrendingUpIcon,
			path: "/insight",
		},
		{
			title: "Organisasjon",
			icon: GitForkIcon,
			path: "/organization",
		},
		{
			title: "Ressurser",
			icon: BookOpenIcon,
			path: "/resources",
		},
		{
			title: ASSISTANT_TITLE,
			icon: BotIcon,
			path: "/assistant",
			feature: "assistant",
		},
	],
	pages: [
		{
			title: "Sider",
			icon: FileIcon,
			path: "/pages",
		},
	],
	admin: [
		{ title: "Studenter", icon: UsersIcon, path: "/students" },
		{ title: "Bedrifter", icon: BuildingIcon, path: "/companies" },
		{ title: "Økonomi", icon: BanknoteIcon, path: FINANCE_PATH },
		{ title: "Semesterplan", icon: CalendarRangeIcon, path: "/semesterplan" },
		{ title: "Styremøter", icon: PresentationIcon, path: "/meetings" },
		{ title: "Mat", icon: UtensilsIcon, path: "/food", feature: "food" },
	],
} satisfies Record<string, SidebarItem[]>;

export type SidebarGroupKey = keyof typeof sidebarNavigation;

export function listVisibleItems(
	group: SidebarGroupKey,
	enabled: Record<GatedFeature, boolean>,
): SidebarItem[] {
	return sidebarNavigation[group].filter(
		(item: SidebarItem) => item.feature === undefined || enabled[item.feature],
	);
}
