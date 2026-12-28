"use client";

import type { Doc } from "@workspace/backend/convex/dataModel";
import { huginUrl } from "@workspace/shared/constants/hugin-url";
import { formatDay } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { Link2 } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

const FORM_URL = `${huginUrl()}/bestill-bedpres`;

function formStatus(semester: Doc<"semesters">, dates: readonly Doc<"semesterDates">[]): string {
	if (semester.status === "closed") return "Søknadsperioden er stengt.";
	if (semester.status === "draft") {
		return "Skjemaet på Hugin er ikke åpnet ennå. Sett datoer og frist under Innstillinger.";
	}
	const closed = dates.filter((date) => date.closedLabel !== undefined).length;
	const details = [
		...(semester.applicationDeadline
			? [`Søknadsfrist ${formatDay(semester.applicationDeadline, "long")}`]
			: []),
		`${dates.length - closed} åpne datoer`,
		`${closed} stengt`,
	];
	return `Skjemaet på Hugin er åpent. ${details.join(" · ")}.`;
}

export function DistributionEmpty({
	semester,
	dates,
}: Readonly<{ semester: Doc<"semesters">; dates: readonly Doc<"semesterDates">[] }>) {
	const router = useRouter();
	const pathname = usePathname();
	const searchParams = useSearchParams();

	const openSettings = () => {
		const params = new URLSearchParams(searchParams);
		params.set("tab", "innstillinger");
		router.replace(`${pathname}?${params.toString()}`, { scroll: false });
	};

	const copyFormLink = async () => {
		try {
			await navigator.clipboard.writeText(FORM_URL);
			toast.success("Lenken til skjemaet er kopiert.");
		} catch {
			toast.error(`Kunne ikke kopiere lenken. Den er ${FORM_URL}`);
		}
	};

	return (
		<EmptyState
			title="Ingen søknader ennå"
			action={
				<>
					{semester.status === "open" && (
						<Button variant="outline" onClick={() => void copyFormLink()}>
							<Link2 aria-hidden />
							Kopier lenke til skjemaet
						</Button>
					)}
					<Button variant="outline" onClick={openSettings}>
						Innstillinger
					</Button>
				</>
			}
		>
			{formStatus(semester, dates)}
		</EmptyState>
	);
}
