import { api } from "@workspace/backend/convex/api";
import { BOARD_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { WEBSITE_POSITIONS } from "@workspace/shared/organization/position";
import ResponsiveCenterContainer from "@workspace/ui/components/responsive-center-container";
import { Title } from "@workspace/ui/components/title";
import { fetchQuery } from "convex/nextjs";
import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import ContainerCard from "@/components/cards/container-card";
import LargeUserCard from "@/components/cards/large-user";
import TwoColumns from "@/components/common/two-columns";

export const metadata: Metadata = {
	title: "Si ifra",
};

export default async function ContactPage() {
	"use cache";
	cacheLife("max");

	const studentContact = await fetchQuery(api.users.organization.queries.getBoardMemberByPosition, {
		position: WEBSITE_POSITIONS.contact,
	});

	return (
		<ResponsiveCenterContainer>
			<Title>Si Ifra</Title>
			<TwoColumns
				main={
					<ContainerCard>
						<div className="flex flex-col gap-4">
							<h2 className="scroll-m-10 pb-2 text-3xl font-semibold tracking-tight first:mt-0">
								Opplevd noe ugreit?
							</h2>
							<p className="leading-7">
								Dersom du har opplevd ubehagelige hendelser eller situasjoner under et av Navets
								arrangementer, oppfordrer vi deg sterkt til å si ifra. Det er viktig for oss å vite,
								uansett om det involverer en bedriftsrepresentant, en annen student, eller et medlem
								av Navet. Om ønskelig vil all informasjon du deler bli behandlet med full
								konfidensialitet.
							</p>
							<p className="leading-7">
								Du kan alltid kontakte vår studentkontakt, nestleder eller et annet styremedlem
								dersom du trenger å diskutere en sak eller ønsker veiledning.
							</p>
							<p className="leading-7">
								Vær trygg på at alle innmeldte saker vil bli tatt på alvor. Om det kommer inn
								rapporter som krever en upartisk behandling, vil vi vurdere å bringe saken videre
								til studieadministrasjonen eller andre relevante parter for en objektiv vurdering.
							</p>
							<p className="leading-7">
								<strong>Skjema</strong>:{" "}
								<a
									href="https://nettskjema.no/a/528318#/page/1"
									rel="noopener"
									target="_blank"
									title="Skjema"
									className="text-primary underline dark:text-primary-foreground"
								>
									https://nettskjema.no/a/528318#/page/1
								</a>
							</p>
						</div>
					</ContainerCard>
				}
				aside={
					<LargeUserCard
						title="Studentkontakt"
						fullName={
							(studentContact &&
								`${studentContact.firstName ?? ""} ${studentContact.lastName ?? ""}`.trim()) ??
							"Studentkontakt"
						}
						email={
							studentContact
								? (studentContact.positionEmail ?? studentContact.email ?? BOARD_CONTACT_EMAIL)
								: BOARD_CONTACT_EMAIL
						}
						imageUrl={studentContact?.image}
						initials="SK"
					/>
				}
			/>
		</ResponsiveCenterContainer>
	);
}
