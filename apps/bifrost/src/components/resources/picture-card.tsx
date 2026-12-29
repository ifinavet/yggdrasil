import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@workspace/ui/components/card";
import { cn } from "@workspace/ui/lib/utils";
import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import { type CardIcon, cardIcons } from "@/constants/resource-constants";

export function PictureCard({
	href,
	title,
	description,
	note,
	background,
	icon,
	className,
}: Readonly<{
	href: string;
	title: string;
	description: string;
	note?: string;
	background: StaticImageData;
	icon: CardIcon;
	className?: string;
}>) {
	const { Icon } = cardIcons[icon];
	return (
		<Link
			href={href}
			className={cn(
				"group block rounded-xl focus-visible:ring-[3px] focus-visible:ring-ring/50",
				className,
			)}
		>
			<Card className="h-full gap-1 overflow-hidden border-0 pt-0 pb-5 shadow-sm transition-shadow group-hover:shadow-md">
				<div aria-hidden className="relative mb-4 h-28 overflow-hidden">
					<Image
						src={background}
						alt=""
						fill
						sizes="(min-width: 640px) 24rem, 100vw"
						className="object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none"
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
	);
}
