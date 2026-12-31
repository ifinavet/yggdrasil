import { ActionButton } from "@workspace/ui/components/action-button";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";

export function IconLink({
	icon: Icon,
	label,
	href,
}: Readonly<{ icon: LucideIcon; label: string; href: string }>) {
	return (
		<ActionButton
			asChild
			hint={label}
			variant="ghost"
			size="icon-sm"
			className="text-muted-foreground"
		>
			<Link href={href} aria-label={label}>
				<Icon aria-hidden />
			</Link>
		</ActionButton>
	);
}
