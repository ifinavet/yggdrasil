"use client";

import { api } from "@workspace/backend/convex/api";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { useMutation } from "convex/react";
import { ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { usePostHog } from "posthog-js/react";
import { toast } from "sonner";
import { useSelectedEventsStore } from "@/lib/stores/selected-events";

export default function SelectedEvents() {
	const posthog = usePostHog();

	const router = useRouter();

	const selectedEvents = useSelectedEventsStore((state) => state.events);
	const clearSelectedEvents = useSelectedEventsStore((state) => state.clearEvents);

	const updateSelectedEvents = useMutation(api.events.mutations.updatePublishedStatus);
	const setPublished = (published: boolean, doneVerb: string, actionNoun: string) =>
		updateSelectedEvents({ ids: selectedEvents, newPublishedStatus: published })
			.then(() => {
				toast.success(`${doneVerb} ${selectedEvents.length} arrangementer!`, {
					description: formatOsloDate(Date.now(), DATE_PATTERNS.fullDateTime),
				});

				clearSelectedEvents();
				router.refresh();
			})
			.catch((error) => {
				toast.error(`Noe gikk galt med ${actionNoun}!`, {
					description: getConvexErrorMessage(error),
				});

				posthog.captureException(error, { site: "bifrost" });
			});

	return (
		selectedEvents.length > 0 && (
			<div className="flex gap-4">
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button variant="outline" className="group">
							Oppdater {selectedEvents.length} valgte arrangementer
							<ChevronDown className="ml-2 h-4 w-4 transition-transform duration-200 group-data-[state=open]:rotate-180" />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent>
						<DropdownMenuItem onClick={() => void setPublished(true, "Publiserte", "publisering")}>
							Publisher alle valgte
						</DropdownMenuItem>
						<DropdownMenuItem
							onClick={() => void setPublished(false, "Avpubliserte", "avpublisering")}
						>
							Avpublisher alle valgte
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
		)
	);
}
