import { Heading, Text } from "react-email";
import { MistakeContactText } from "../components/mistake-contact-text.js";
import { PointsProfileSection } from "../components/points-profile-section.js";
import { TailwindEmailLayout } from "../components/tailwind-email-layout.js";

export default function LockedOutEmail() {
	return (
		<TailwindEmailLayout preview="Du har fått for mange prikker.">
			<Heading as="h1" className="text-primary dark:text-primary-light">
				Du har fått for mange prikker
			</Heading>

			<Text className="text-lg">
				Ettersom at du har fått for mange prikker, så vil du ikke ha mulighet til å melde deg på nye
				bedriftspresentasjoner.
			</Text>

			<Text className="pt-4">
				Hver prikk varer i 6 måneder, og du kan melde deg på nye bedriftspresentasjoner når du har
				færre enn 3 prikker.
			</Text>

			<PointsProfileSection />

			<MistakeContactText />
		</TailwindEmailLayout>
	);
}
