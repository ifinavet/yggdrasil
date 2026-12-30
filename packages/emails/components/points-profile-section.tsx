import { MIDGARD_URL } from "@workspace/shared/constants/urls";
import { Section, Text } from "react-email";

export function PointsProfileSection() {
	return (
		<Section>
			<Text className="text-foreground">
				Du kan se dine prikkene på{" "}
				<a
					href={`${MIDGARD_URL}/profile`}
					className="text-primary underline dark:text-primary-light"
				>
					din side.
				</a>
			</Text>
		</Section>
	);
}
