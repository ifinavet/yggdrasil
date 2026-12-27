import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar";
import { cn } from "@workspace/ui/lib/utils";
import type { Member } from "./members";

function initials(name: string) {
	const words = name.split(/\s+/).filter(Boolean);
	return [words.at(0), words.length > 1 ? words.at(-1) : undefined]
		.map((word) => word?.charAt(0) ?? "")
		.join("");
}

export function MemberAvatar({
	member,
	className,
}: Readonly<{ member: Member; className?: string }>) {
	return (
		<Avatar aria-hidden className={cn("size-10 text-sm font-medium", className)}>
			<AvatarImage src={(!member.pending && member.image) || undefined} alt="" />
			<AvatarFallback>{initials(member.fullName)}</AvatarFallback>
		</Avatar>
	);
}
