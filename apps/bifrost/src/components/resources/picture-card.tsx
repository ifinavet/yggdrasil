import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@workspace/ui/components/card";
import Link from "next/link";
import { type CardIcon, cardIcons } from "@/constants/resource-constants";
import type { FolderArt } from "@/lib/folder-art";
import { FavoriteButton } from "./favorite-button";
import { FolderPicture } from "./folder-picture";

export function PictureCard({
	favoriteKey,
	href,
	title,
	description,
	note,
	art,
	icon,
}: Readonly<{
	favoriteKey: string;
	href: string;
	title: string;
	description: string;
	note?: string;
	art: FolderArt;
	icon: CardIcon;
}>) {
	const { Icon } = cardIcons[icon];
	return (
		<div className="relative">
			<Link
				href={href}
				className="group block h-full rounded-xl focus-visible:ring-[3px] focus-visible:ring-ring/50"
			>
				<Card className="h-full gap-1 overflow-hidden border-0 pt-0 pb-5 shadow-sm transition-shadow group-hover:shadow-md">
					<div aria-hidden className="relative mb-4 h-28 overflow-hidden">
						<FolderPicture
							{...art}
							seed={favoriteKey}
							className="size-full transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none"
						/>
						<div className="absolute bottom-3 left-6 flex size-14 items-center justify-center rounded-2xl bg-background text-foreground shadow-lg">
							<Icon className="size-7" strokeWidth={1.75} />
						</div>
					</div>
					<CardHeader>
						<CardTitle className="text-lg leading-snug">{title}</CardTitle>
					</CardHeader>
					<CardContent>
						<CardDescription className="leading-relaxed">{description}</CardDescription>
						{note && <p className="mt-2 text-sm font-medium text-foreground">{note}</p>}
					</CardContent>
				</Card>
			</Link>
			<FavoriteButton
				favoriteKey={favoriteKey}
				name={title}
				className="absolute top-3 right-3 dark:bg-background"
			/>
		</div>
	);
}
