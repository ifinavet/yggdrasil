import { huginUrl } from "@workspace/shared/constants/hugin-url";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Callout } from "@workspace/ui/components/products/callout";
import { toast } from "sonner";
import { type Candidate, mailSubjects, type Overview } from "./model";

async function copyLink() {
	const url = `${huginUrl()}/admissions`;
	try {
		await navigator.clipboard.writeText(url);
		toast.success("Lenken er kopiert. Søkeren må logge inn for å se søknaden.");
	} catch {
		toast.error(`Kopier lenken manuelt: ${url}`);
	}
}

export function DeliveryIssue({
	delivery,
	candidate,
	onOpen,
}: Readonly<{
	delivery: Overview["deliveryIssues"][number];
	candidate?: Candidate;
	onOpen: (id: string) => void;
}>) {
	const delayed = delivery.status === "delayed";
	return (
		<Callout tone={delayed ? "warning" : "danger"}>
			<div className="grid gap-1">
				<div>
					<strong>{mailSubjects[delivery.kind]}</strong>{" "}
					{candidate && (
						<ActionButton
							hint="Vis søknaden og e-posthistorikken."
							variant="link"
							onClick={() => onOpen(candidate._id)}
						>
							{candidate.name}
						</ActionButton>
					)}
				</div>
				<p>{delivery.error}</p>
				{candidate?.email && <p className="break-all">Registrert adresse: {candidate.email}</p>}
				{candidate && (
					<>
						<p>
							{delayed
								? "Hvis det haster, kontakt søkeren gjennom en annen bekreftet kanal."
								: "Kontakt søkeren gjennom en annen bekreftet kanal."}{" "}
							Del bare lenken til Hugin. Søkeren må logge inn for å se søknaden.
						</p>
						<ActionButton
							className="w-fit"
							variant="outline"
							hint="Kopierer en lenke uten personopplysninger. Ingen e-post sendes."
							onClick={() => void copyLink()}
						>
							Kopier lenke til Hugin
						</ActionButton>
					</>
				)}
			</div>
		</Callout>
	);
}
