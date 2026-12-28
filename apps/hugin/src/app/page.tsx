import { MIDGARD_URL } from "@workspace/shared/constants";
import { Button } from "@workspace/ui/components/button";
import { StatusCard } from "@workspace/ui/components/status-card";
import { ExternalLink, MapPinOff } from "lucide-react";
import Link from "next/link";

export default function Page() {
	return (
		<StatusCard icon={MapPinOff} title="Det ser ut som du har gått deg vill">
			<p className="text-muted-foreground">
				Du er nok ute etter hovedsiden vår. Trykk på knappen under for å gå tilbake til ifinavet.no.
			</p>

			<Button asChild className="w-full">
				<Link href={MIDGARD_URL} target="_blank" rel="noopener noreferrer">
					<ExternalLink className="mr-2 h-4 w-4" />
					Gå til ifinavet.no
				</Link>
			</Button>
		</StatusCard>
	);
}
