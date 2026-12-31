import { Box } from "@workspace/ui/components/box";
import { formatShortDayTitle } from "../format";

export function ApplicationDates({
	applications,
}: Readonly<{
	applications: readonly { _id: string; assignedDate?: string; registry: { name: string } }[];
}>) {
	return (
		<Box as="ul" tone="plain" isDivided className="max-h-60 overflow-y-auto text-sm">
			{applications.map((application) => (
				<li key={application._id} className="flex justify-between gap-3 px-3 py-2">
					<span className="truncate font-medium">{application.registry.name}</span>
					<span className="shrink-0 text-muted-foreground tabular-nums">
						{application.assignedDate && formatShortDayTitle(application.assignedDate)}
					</span>
				</li>
			))}
		</Box>
	);
}
