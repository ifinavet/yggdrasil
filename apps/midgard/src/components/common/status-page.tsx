import { WEB_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import ResponsiveCenterContainer from "@workspace/ui/components/responsive-center-container";
import { Heading } from "@workspace/ui/components/title";
import { Home } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export default function StatusPage({
	code,
	title,
	description,
	details,
	action,
	hints,
	mailLabel,
}: Readonly<{
	code: number;
	title: string;
	description: string;
	details?: ReactNode;
	action?: ReactNode;
	hints: readonly (readonly [string, string])[];
	mailLabel: string;
}>) {
	const cards = [
		...hints,
		["Kontakt oss", "Trenger du hjelp? Ta kontakt med support hvis problemet vedvarer."],
	] as const;

	return (
		<ResponsiveCenterContainer className="text-center">
			<div className="mx-auto w-full max-w-xl">
				<div className="mb-6 inline-flex items-center rounded-full border px-3 py-1 text-xs text-muted-foreground">
					<span className="mr-2 inline-flex h-2 w-2 rounded-full bg-destructive" /> Feil {code}
				</div>

				<Heading as="h1" size="4xl" className="mb-3 sm:text-5xl">
					{title}
				</Heading>

				<p className="mb-8 text-balance text-muted-foreground">{description}</p>

				{details}

				<div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
					<Button asChild className="text-primary-foreground">
						<Link href="/">
							<Home className="mr-2 size-4" />
							Gå til forsiden
						</Link>
					</Button>
					{action}
				</div>

				<div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-3">
					{cards.map(([heading, text]) => (
						<Box key={heading} tone="plain" className="p-4 text-left">
							<h3 className="mb-1 font-semibold">{heading}</h3>
							<p className="text-sm text-muted-foreground">{text}</p>
							{heading === "Kontakt oss" && (
								<a
									className="text-sm text-muted-foreground italic"
									href={`mailto:${WEB_CONTACT_EMAIL}`}
								>
									{mailLabel}
								</a>
							)}
						</Box>
					))}
				</div>
			</div>
		</ResponsiveCenterContainer>
	);
}
