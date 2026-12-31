import { pluralize } from "@workspace/shared/utils";
import { getFolderDetails, getFolderPath } from "@/constants/resource-constants";
import { PictureCard } from "./picture-card";

export function FolderCard({ name, count }: Readonly<{ name: string; count?: number }>) {
	return (
		<PictureCard
			favoriteKey={name}
			href={getFolderPath(name)}
			title={name}
			note={count === undefined ? "Mappe" : pluralize(count, "ressurs", "ressurser")}
			{...getFolderDetails(name)}
		/>
	);
}
