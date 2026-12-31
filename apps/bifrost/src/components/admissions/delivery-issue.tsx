import { getHuginUrl } from "@workspace/shared/constants/hugin-url";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Note } from "@workspace/ui/components/note";
import { copyText } from "@workspace/ui/lib/copy-text";
import { type Candidate, mailSubjects, type Overview } from "./model";

function copyLink() {
	const url = `${getHuginUrl()}/admissions`;
	copyText(
		url,
		"Lenken er kopiert. Søkeren må logge inn for å se søknaden.",
		`Kopier lenken manuelt: ${url}`,
	);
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
	const isDelayed = delivery.status === "delayed";
	return (
		<Note tone={isDelayed ? "warn" : "bad"}>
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
							{isDelayed
								? "Hvis det haster, kontakt søkeren gjennom en annen bekreftet kanal."
								: "Kontakt søkeren gjennom en annen bekreftet kanal."}{" "}
							Del bare lenken til Hugin. Søkeren må logge inn for å se søknaden.
						</p>
						<ActionButton
							className="w-fit"
							variant="outline"
							hint="Kopierer en lenke uten personopplysninger. Ingen e-post sendes."
							onClick={() => copyLink()}
						>
							Kopier lenke til Hugin
						</ActionButton>
					</>
				)}
			</div>
		</Note>
	);
}
