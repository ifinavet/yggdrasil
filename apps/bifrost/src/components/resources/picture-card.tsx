import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@workspace/ui/components/card";
import { cn } from "@workspace/ui/lib/utils";
import Link from "next/link";
import {
	type CardColor,
	type CardPicture,
	cardColors,
	cardPictures,
} from "@/constants/resource-constants";

const SIDE =
	"flex size-11 items-center justify-center rounded-xl bg-background/80 text-foreground shadow-sm";

export function PictureCard({
	href,
	title,
	description,
	note,
	color,
	picture,
	className,
}: Readonly<{
	href: string;
	title: string;
	description: string;
	note?: string;
	color: CardColor;
	picture: CardPicture;
	className?: string;
}>) {
	const { main: Main, left: Left, right: Right } = cardPictures[picture];
	return (
		<Link
			href={href}
			className={cn(
				"group block rounded-xl focus-visible:ring-[3px] focus-visible:ring-ring/50",
				className,
			)}
		>
			<Card className="h-full gap-1 overflow-hidden border-0 pt-0 pb-5 shadow-sm transition-shadow group-hover:shadow-md">
				<div
					aria-hidden
					className={cn("mb-4 flex h-28 items-center justify-center gap-3", cardColors[color])}
				>
					<div className={cn(SIDE, "-rotate-6")}>
						<Left className="size-5" />
					</div>
					<div className="flex size-18 items-center justify-center rounded-2xl bg-background text-foreground shadow-lg transition-transform group-hover:scale-105 motion-reduce:transition-none">
						<Main className="size-9" strokeWidth={1.75} />
					</div>
					<div className={cn(SIDE, "rotate-6")}>
						<Right className="size-5" />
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
	);
}
