import { REGISTRATION_STATUS_LABELS, type RegistrationStatus } from "@workspace/shared/constants";
import { Badge } from "@workspace/ui/components/badge";

const STATUS_COLORS: Partial<Record<RegistrationStatus, string>> = {
	pending: "bg-status-offer text-status-offer-foreground",
	waitlist: "bg-status-waitlist text-status-waitlist-foreground",
};

export function RegistrationStatusBadge({ status }: Readonly<{ status: RegistrationStatus }>) {
	return (
		<Badge
			variant={status === "pending" ? "secondary" : "default"}
			className={STATUS_COLORS[status]}
		>
			{REGISTRATION_STATUS_LABELS[status]}
		</Badge>
	);
}
