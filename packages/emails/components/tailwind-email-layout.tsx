import type { ReactNode } from "react";
import { Container, Font, Head, Html, Img, Preview, pixelBasedPreset, Tailwind } from "react-email";
import { BRAND_PRIMARY_COLOR, NAVET_LOGO_URL } from "../constants.js";

export function TailwindEmailLayout({
	preview,
	containerClassName = "",
	children,
}: Readonly<{ preview: string; containerClassName?: string; children: ReactNode }>) {
	return (
		<Html lang="no">
			<Head>
				<Font fontFamily="Helvetica" fallbackFontFamily="sans-serif" />
			</Head>

			<Preview>{preview}</Preview>

			<Tailwind
				config={{
					presets: [pixelBasedPreset],
					theme: {
						extend: {
							colors: {
								primary: BRAND_PRIMARY_COLOR,
								foreground: "#111827",
								muted: { DEFAULT: "#f3f4f6", foreground: "#374151" },
							},
						},
					},
				}}
			>
				<Container
					className={`mx-auto my-auto ${containerClassName} w-full max-w-[600px] px-4 py-8`}
				>
					<Img src={NAVET_LOGO_URL} alt="Navet Logo" height="50px" className="pb-4" />

					{children}
				</Container>
			</Tailwind>
		</Html>
	);
}
