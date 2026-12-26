import { MIDGARD_URL } from "@workspace/shared/constants/urls";
import { Section, Text } from "react-email";

export function PointsProfileSection() {
	return (
		<Section>
			<Text className="text-gray-800">
				Du kan se dine prikkene på{" "}
				<a
					href={`${MIDGARD_URL}/profile`}
					className="text-primary dark:text-primary-light underline"
				>
					din side.
				</a>
			</Text>
		</Section>
	);
}
