import { SiGithub } from "@icons-pack/react-simple-icons";
import { REPOSITORY_URL } from "@workspace/shared/constants";
import { Button } from "@workspace/ui/components/button";
import ThemeSwitcher from "@workspace/ui/components/theme-switcher";
import Link from "next/link";

export default function Footer() {
	return (
		<footer className="z-20 flex w-full justify-center bg-primary py-10 text-primary-foreground dark:bg-muted">
			<div className="flex h-fit w-full max-w-6xl flex-wrap justify-between gap-8 px-8">
				<div className="flex flex-col gap-2 px-4 sm:px-0">
					<div className="font-semibold text-lg">IFI-Navet</div>
					<p className="leading-none">Postboks 1080 Blindern </p>
					<p className="leading-none">Institutt for informatikk</p>
					<p className="leading-none">0316 Oslo, Norway</p>
					<a
						href={REPOSITORY_URL}
						target="_blank"
						rel="noopener noreferrer"
						aria-label="Kildekoden på GitHub"
						className="mt-2 w-fit rounded-sm transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2"
					>
						<SiGithub size={28} aria-hidden="true" />
					</a>
				</div>
				<div className="flex flex-col items-start gap-2 sm:items-end">
					<Button
						type="button"
						variant="link"
						className="text-base text-inherit"
						asChild
					>
						<Link href="/info/personvernerklaering">Personvernerklæring</Link>
					</Button>
					<Button
						type="button"
						variant="link"
						className="text-base text-inherit"
						asChild
					>
						<Link href="/info/retningslinjer">Retningslinjer</Link>
					</Button>
					<Button
						type="button"
						variant="link"
						className="text-base text-inherit"
						asChild
					>
						<Link href="/info/vedtekter">Vedtekter</Link>
					</Button>
					<ThemeSwitcher />
				</div>
			</div>
		</footer>
	);
}
