import type { Doc } from "@workspace/backend/convex/dataModel";
import { getTopic, isCardIcon } from "@/constants/resource-constants";
import { PictureCard } from "./picture-card";

export default function ResourceCard({ resource }: Readonly<{ resource: Doc<"resources"> }>) {
	const topic = getTopic(resource.tag);
	return (
		<PictureCard
			target={resource._id}
			href={`/resources/${resource._id}`}
			title={resource.title}
			description={resource.excerpt}
			note={resource.published ? undefined : "Upublisert"}
			background={topic.background}
			icon={isCardIcon(resource.icon) ? resource.icon : topic.icon}
		/>
	);
}
