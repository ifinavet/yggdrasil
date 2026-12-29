import { resourceTopic, topicPath } from "@/constants/resource-constants";
import { PictureCard } from "./picture-card";

export function TopicCard({ topic, count }: Readonly<{ topic: string; count?: number }>) {
	return (
		<PictureCard
			target={topic}
			href={topicPath(topic)}
			title={topic}
			note={count === undefined ? "Mappe" : `${count} ${count === 1 ? "ressurs" : "ressurser"}`}
			{...resourceTopic(topic)}
		/>
	);
}
