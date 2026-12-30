import type { GatedFeature } from "@workspace/shared/feature-flags";
import {
	BanknoteIcon,
	BookOpenIcon,
	BriefcaseIcon,
	BuildingIcon,
	CalendarIcon,
	CalendarRangeIcon,
	ClipboardListIcon,
	FileIcon,
	FlagIcon,
	GitForkIcon,
	type LucideIcon,
	MessageCircleQuestionIcon,
	PresentationIcon,
	ReceiptIcon,
	TrendingUpIcon,
	TrophyIcon,
	UserPlusIcon,
	UsersIcon,
	UtensilsIcon,
} from "lucide-react";
import { PRODUCT_ROUTES } from "@/components/products/product-routes";

export type SidebarItem = {
	title: string;
	icon: LucideIcon;
	path: string;
	feature?: GatedFeature;
};

export type SidebarSection = {
	title?: string;
	items: SidebarItem[];
};

export const sidebarNavigation = {
	main: [
		{
			items: [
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
					title: "Leaderboard",
					icon: TrophyIcon,
					path: "/leaderboard",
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
					title: "Spør Navet",
					icon: MessageCircleQuestionIcon,
					path: "/assistant",
					feature: "assistant",
				},
			],
		},
	],
	pages: [
		{
			items: [
				{
					title: "Sider",
					icon: FileIcon,
					path: "/pages",
				},
			],
		},
	],
	admin: [
		{
			title: "Personer",
			items: [
				{ title: "Opptak", icon: UserPlusIcon, path: "/admissions" },
				{
					title: "Studenter",
					icon: UsersIcon,
					path: "/students",
				},
			],
		},
		{
			title: "Bedrifter og økonomi",
			items: [
				{
					title: "Bedrifter",
					icon: BuildingIcon,
					path: "/companies",
				},
				{
					title: "Produkter",
					icon: BanknoteIcon,
					path: PRODUCT_ROUTES.list,
				},
				{
					title: "Fakturaer",
					icon: ReceiptIcon,
					path: "/invoicing",
				},
			],
		},
		{
			title: "Planlegging",
			items: [
				{
					title: "Semesterplan",
					icon: CalendarRangeIcon,
					path: "/semesterplan",
				},
				{
					title: "Møter",
					icon: PresentationIcon,
					path: "/meetings",
				},
				{
					title: "Mat",
					icon: UtensilsIcon,
					path: "/food",
					feature: "food",
				},
				{
					title: "Skjemaer",
					icon: ClipboardListIcon,
					path: "/feedback-forms",
				},
			],
		},
		{
			title: "Spør Navet",
			items: [
				{
					title: "Meldte feil",
					icon: FlagIcon,
					path: "/assistant-reports",
					feature: "assistant",
				},
			],
		},
	],
} satisfies Record<string, SidebarSection[]>;

export type SidebarGroupKey = keyof typeof sidebarNavigation;

export function listVisibleSections(
	group: SidebarGroupKey,
	enabled: Record<GatedFeature, boolean>,
): SidebarSection[] {
	return sidebarNavigation[group]
		.map((section: SidebarSection) => ({
			...section,
			items: section.items.filter((item) => item.feature === undefined || enabled[item.feature]),
		}))
		.filter((section) => section.items.length > 0);
}
