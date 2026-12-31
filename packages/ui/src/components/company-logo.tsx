import { cn } from "@workspace/ui/lib/utils";
import Image from "next/image";

const LOGO_SIZES = {
	sm: { pixels: 32, className: "size-8 rounded-md text-xs" },
	lg: { pixels: 48, className: "size-12 rounded-lg text-caption" },
	xl: { pixels: 64, className: "size-16 rounded-lg text-lg" },
};

export function CompanyLogo({
	name,
	url,
	size = "sm",
}: Readonly<{ name: string; url: string | null; size?: keyof typeof LOGO_SIZES }>) {
	const { pixels, className } = LOGO_SIZES[size];

	if (!url) {
		return (
			<span
				className={cn(
					"inline-grid flex-none place-items-center bg-muted font-bold text-muted-foreground",
					className,
				)}
			>
				{name.slice(0, 2)}
			</span>
		);
	}

	return (
		<span
			className={cn("inline-grid flex-none place-items-center overflow-hidden bg-white text-black", className)}
		>
			<Image
				src={url}
				alt={name}
				width={pixels}
				height={pixels}
				className="size-full object-contain p-1"
			/>
		</span>
	);
}
