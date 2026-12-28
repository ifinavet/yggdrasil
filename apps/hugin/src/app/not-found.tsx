import { MIDGARD_URL } from "@workspace/shared/constants";
import { WEB_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { Button } from "@workspace/ui/components/button";
import { StatusCard } from "@workspace/ui/components/status-card";
import { ExternalLink, FileQuestion, Mail } from "lucide-react";
import Link from "next/link";

export default function NotFound() {
	return (
		<StatusCard
			icon={FileQuestion}
			title="Siden ble ikke funnet"
			description="Denne siden eksisterer ikke eller har blitt flyttet."
		>
			<p className="text-muted-foreground">
				Du har mest sannsynlig havnet her ved en feil. Prøv å gå tilbake til ifinavet.no.
			</p>

			<Button asChild className="w-full">
				<Link href={MIDGARD_URL} target="_blank" rel="noopener noreferrer">
					<ExternalLink className="mr-2 h-4 w-4" />
					Gå til ifinavet.no
				</Link>
			</Button>

			<div className="border-t pt-4">
				<p className="text-sm text-muted-foreground">
					Tror du dette er en feil?{" "}
					<a
						href={`mailto:${WEB_CONTACT_EMAIL}`}
						className="inline-flex items-center gap-1 text-primary hover:underline"
					>
						<Mail className="h-3 w-3" />
						Kontakt webansvarlig
					</a>
				</p>
			</div>
		</StatusCard>
	);
}
