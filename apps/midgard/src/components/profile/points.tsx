import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { POINT_LIMIT, totalPoints } from "@workspace/shared/constants";
import { EVENT_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Box } from "@workspace/ui/components/box";
import { cn } from "@workspace/ui/lib/utils";
import { fetchQuery } from "convex/nextjs";

function getPointsText(points: number) {
	if (points === 0) return "Du er kjempeflink! Du har ingen prikker. Fortsett slik.";

	if (points === 1)
		return "Hmm, du har 1 prikk, men det er sånt som skjer, vi må bare ikke la det fortsette slik.";

	if (points === 2)
		return "Huff! Dette er virkelig ikke bra, du har 2 prikker. En prikk til og du vil ikke ha muligheten til å melde deg på bedriftspresentasjoner igjen!";

	return `Uff! Dette er virkelig ikke bra. Du har fått ${points} prikker. Dette vil medføre at du ikke kan melde deg på arrangementer.`;
}

export default async function Points({ className }: Readonly<{ className?: string }>) {
	const token = await getAuthToken();
	const points = await fetchQuery(api.points.queries.getCurrentStudentsPoints, {}, { token });

	const numberOfPoints = totalPoints(points ?? []);

	return (
		<Box
			tone="plain"
			className={cn(
				"grid gap-4 border-primary/20 px-8 py-10 shadow-sm dark:bg-zinc-800",
				className,
			)}
		>
			<div className="grid gap-6">
				<div className="flex w-full justify-center gap-4">
					{Array.from({ length: POINT_LIMIT }).map((_, index) => {
						const idx = index + 1;
						return (
							<div
								key={`point-${idx}`}
								className={`aspect-square h-full min-h-16 w-full max-w-16 rounded-full ${idx <= numberOfPoints ? "bg-primary dark:bg-primary-light" : "bg-zinc-300/50 dark:bg-zinc-700/50"}`}
							/>
						);
					})}
				</div>
				<p className="text-sm tracking-normal text-zinc-600 dark:text-muted-foreground">
					{getPointsText(numberOfPoints)}
				</p>
				{points && points.length > 0 && (
					<ul className="grid gap-3">
						{points.map((point) => (
							<Box
								as="li"
								tone="plain"
								key={point._id}
								className="grid gap-1 border-primary/20 px-4 py-3 text-sm"
							>
								<span>{point.reason}</span>
								<span className="text-zinc-600 dark:text-muted-foreground">
									{`Forsvinner ${formatOsloDate(point.expiresAt, DATE_PATTERNS.shortDateWithYear)}`}
								</span>
							</Box>
						))}
					</ul>
				)}
			</div>
			<p className="text-lg font-semibold tracking-tight text-balance text-primary dark:text-primary-foreground">
				Ved tre prikker får du ikke mulighet til å melde deg på bedriftspresentasjoner, hver prikk
				varer 6 måneder.
			</p>
			<p className="text-lg font-semibold tracking-tight text-balance text-primary dark:text-primary-foreground">
				Navet har innført et prikksystem, der sen eller manglende avmelding kan hindre andre
				studenter i å delta på bedriftspresentasjoner.
			</p>
			<div className="grid gap-4">
				<p className="font-semibold text-pretty text-primary dark:text-primary-foreground">
					Slik fungerer systemet:
				</p>
				<p>Avmeldingsfrist er 24 timer før arrangementet starter.</p>

				<div>
					<p>Automatiske prikker:</p>
					<ul className="grid gap-2">
						<li>1 prikk - Sen avmelding</li>
						<li>1 prikk - Sent oppmøte til arrangementet</li>
						<li>2 prikker - Ikke møtt opp uten å melde seg av</li>
					</ul>
				</div>

				<div>
					<p>Andre prikker:</p>
					<ul className="grid gap-2">
						<li>
							1 prikk - Ikke til stede gjennom hele bedriftspresentasjonen eller workshopen. Du er
							ikke forpliktet til å delta på eventuelle restaurantbesøk eller lignende.
						</li>
						<li>1 prikk - Sjenerende eller forstyrrende oppførsel</li>
					</ul>
				</div>
			</div>
			<p className="text-lg font-semibold tracking-tight text-balance text-primary dark:text-primary-foreground">
				Du er selv ansvarlig for å forsikre deg om at oppmøtet ditt blir registrert på
				arrangementene til Navet.
			</p>

			<p>
				Ved spørsmål kan du sende en epost til:{" "}
				<a
					href={`mailto:${EVENT_CONTACT_EMAIL}`}
					className="cursor-pointer text-primary hover:underline dark:text-primary-foreground"
				>
					{EVENT_CONTACT_EMAIL}
				</a>
			</p>
		</Box>
	);
}
