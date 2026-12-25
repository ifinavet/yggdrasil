export default function ClosingQuote() {
	return (
		<footer className="px-4 py-16">
			<blockquote
				lang="en"
				className="border-muted-foreground/40 text-muted-foreground mx-auto max-w-xl border-l-2 pl-6"
			>
				<p className="font-serif text-lg leading-relaxed text-balance italic">
					"There are years that ask questions and years that answer."
				</p>
				<footer className="mt-3 text-sm">
					Zora Neale Hurston, <cite>Their Eyes Were Watching God</cite>, 1937
				</footer>
			</blockquote>
		</footer>
	);
}
