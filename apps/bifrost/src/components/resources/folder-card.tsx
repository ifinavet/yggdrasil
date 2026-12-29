import { formatCount } from "@workspace/shared/utils";
import { getFolderDetails, getFolderPath } from "@/constants/resource-constants";
import { PictureCard } from "./picture-card";

export function FolderCard({ name, count }: Readonly<{ name: string; count?: number }>) {
	return (
		<PictureCard
			target={name}
			href={getFolderPath(name)}
			title={name}
			note={count === undefined ? "Mappe" : formatCount(count, "ressurs", "ressurser")}
			{...getFolderDetails(name)}
		/>
	);
}
