import { formatInitials } from "@workspace/shared/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar";
import type { Member } from "./members";

export function MemberAvatar({ member }: Readonly<{ member: Member }>) {
	return (
		<Avatar aria-hidden className="size-10 text-sm font-medium">
			<AvatarImage src={(!member.pending && member.image) || undefined} alt="" />
			<AvatarFallback>{formatInitials(member.fullName, { lastWord: true })}</AvatarFallback>
		</Avatar>
	);
}
