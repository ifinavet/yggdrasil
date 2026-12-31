import type { ApplicationStatus } from "@workspace/shared/semester/labels";
import { isActiveStatus } from "@workspace/shared/semester/labels";
import { cn } from "@workspace/ui/lib/utils";
import { Check } from "lucide-react";
import { formatTimestamp } from "../format";
import { STATUS_RING_CLASSES } from "../status";
import { type ApplicationDetails, findLastStatusChange, findLatestOffer } from "./model";

const STEPS = ["Søkt", "Tilbud opprettet", "Bekreftet"] as const;
const STEP_INDEX: Record<ApplicationStatus, number> = {
	applied: 0,
	offer_sent: 1,
	new_date_requested: 1,
	confirmed: 2,
	declined: 0,
	rejected: 0,
	withdrawn: 0,
};

function formatConfirmationStamp(
	current: number,
	status: ApplicationStatus,
	confirmedAt: number | undefined,
): string {
	if (current === 2 && confirmedAt !== undefined) return formatTimestamp(confirmedAt, "dayTime");
	if (status === "offer_sent" || status === "new_date_requested") return "Venter";
	return "–";
}

export function StatusSteps({ details }: Readonly<{ details: ApplicationDetails }>) {
	const { application, offers, activity } = details;
	const { status } = application;
	const isClosed = !isActiveStatus(status);
	const offer = findLatestOffer(offers);
	const confirmedChange = findLastStatusChange(activity, "confirmed");

	const current = isClosed
		? STEP_INDEX[findLastStatusChange(activity, status)?.fromStatus ?? "applied"]
		: STEP_INDEX[status];
	const stamps = [
		formatTimestamp(application._creationTime, "day"),
		current >= 1 && offer ? formatTimestamp(offer.sentAt, "dayTime") : "–",
		formatConfirmationStamp(current, status, confirmedChange?._creationTime),
	];

	return (
		<ol className="mt-1 mb-5 grid grid-cols-3" aria-label="Status">
			{STEPS.map((label, index) => {
				const isReached = index <= current;
				const next = index === current + 1 && !isClosed;
				return (
					<li
						key={label}
						aria-current={index === current ? "step" : undefined}
						className="relative flex flex-col items-center text-center text-caption"
					>
						{index < STEPS.length - 1 && (
							<span
								aria-hidden
								className={cn(
									"absolute top-3.5 left-1/2 h-1 w-full rounded-full bg-border",
									index < current && (isClosed ? "bg-muted-foreground/60" : "bg-status-confirmed"),
								)}
							/>
						)}
						<span
							aria-hidden
							className={cn(
								"relative z-10 grid size-8 place-items-center rounded-full border-2 bg-card text-caption font-semibold text-muted-foreground",
								isReached &&
									(isClosed
										? "border-muted-foreground bg-muted-foreground text-background"
										: "border-status-confirmed bg-status-confirmed text-status-confirmed-foreground"),
								next && cn("text-foreground ring-4", STATUS_RING_CLASSES[status]),
							)}
						>
							{isReached ? <Check className="size-4" strokeWidth={3} /> : index + 1}
						</span>
						<b
							className={cn(
								"mt-2 block font-semibold",
								isClosed && "text-muted-foreground line-through",
							)}
						>
							{label}
						</b>
						<span
							className={cn(
								"text-caption text-muted-foreground tabular-nums",
								isClosed && "line-through",
							)}
						>
							{stamps[index]}
						</span>
					</li>
				);
			})}
		</ol>
	);
}
