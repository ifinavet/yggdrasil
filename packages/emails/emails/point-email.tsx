import { Heading, Section, Text } from "react-email";
import { MistakeContactText } from "../components/mistake-contact-text.js";
import { PointsProfileSection } from "../components/points-profile-section.js";
import { TailwindEmailLayout } from "../components/tailwind-email-layout.js";

export default function PointsEmail({
	severity,
	reason,
}: Readonly<{ severity: number; reason: string }>) {
	const pointsPlural = severity === 1 ? "prikk" : "prikker";

	return (
		<TailwindEmailLayout
			preview={`Du har fått ${severity} ${pointsPlural}.`}
			containerClassName="h-screen max-h-[200px]"
		>
			<Heading as="h1" className="text-primary dark:text-primary-light">
				Du har fått {severity} {pointsPlural}
			</Heading>

			<Text className="text-lg">Årsak til hvorfor du har fått {pointsPlural}:</Text>

			<Section className="min-h-[100px] rounded-lg bg-gray-200 px-6 py-4">
				<Text className="text-pretty text-center text-gray-900 text-lg">{reason}</Text>
			</Section>

			<PointsProfileSection />

			<MistakeContactText />
		</TailwindEmailLayout>
	);
}
