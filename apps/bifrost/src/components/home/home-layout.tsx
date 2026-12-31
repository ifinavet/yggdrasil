import { Heading } from "@workspace/ui/components/title";
import type { ReactNode } from "react";

export function HomeLayout({
	title,
	events,
	favorites,
}: Readonly<{ title: ReactNode; events: ReactNode; favorites: ReactNode }>) {
	return (
		<div className="flex max-h-full flex-col gap-4 overflow-clip">
			<Heading as="h3" size="3xl" hasUnderline>
				{title}
			</Heading>

			<div className="grid max-h-full max-w-[1500px] grid-cols-1 gap-6 overflow-clip lg:grid-cols-2 xl:grid-cols-3">
				<div>
					<Heading as="h3" className="mb-2">
						Kommende arrangementer
					</Heading>
					{events}
				</div>

				<div>
					<Heading as="h3" className="mb-2">
						Favoritter
					</Heading>
					{favorites}
				</div>
			</div>
		</div>
	);
}
