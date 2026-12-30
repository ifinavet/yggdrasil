import { formatInitials } from "@workspace/shared/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar";
import { cn } from "@workspace/ui/lib/utils";
import type { Member } from "./members";

export function MemberAvatar({
	member,
	className,
}: Readonly<{ member: Member; className?: string }>) {
	return (
		<Avatar aria-hidden className={cn("size-10 text-sm font-medium", className)}>
			<AvatarImage src={(!member.pending && member.image) || undefined} alt="" />
			<AvatarFallback>{formatInitials(member.fullName, { lastWord: true })}</AvatarFallback>
		</Avatar>
	);
}
