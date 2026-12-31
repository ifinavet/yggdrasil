import type { Doc } from "@workspace/backend/convex/dataModel";
import { getFolderName } from "@workspace/shared/constants";
import { getFolderDetails, isCardIcon } from "@/constants/resource-constants";
import { PictureCard } from "./picture-card";

export default function ResourceCard({ resource }: Readonly<{ resource: Doc<"resources"> }>) {
	const folder = getFolderDetails(getFolderName(resource));
	return (
		<PictureCard
			favoriteKey={resource._id}
			href={`/resources/${resource._id}`}
			title={resource.title}
			description={resource.excerpt}
			note={resource.published ? undefined : "Upublisert"}
			art={folder.art}
			icon={isCardIcon(resource.icon) ? resource.icon : folder.icon}
		/>
	);
}
