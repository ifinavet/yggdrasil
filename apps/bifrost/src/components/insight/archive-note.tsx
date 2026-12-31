import { Note } from "@workspace/ui/components/note";

const LISTINGS_TEXT =
	"Eldre annonser er importert fra Google Drive. Kildene var tvetydige, så prisene mangler og statistikken blir litt feil.";
const PRICES_TEXT =
	"Inntektene fra eldre arrangementer er for det meste regnet av listeprisen den gangen, ikke av fakturaene.";

export function ArchiveNote({
	hasListings,
	hasPrices,
}: Readonly<{ hasListings: boolean; hasPrices: boolean }>) {
	const texts = [...(hasListings ? [LISTINGS_TEXT] : []), ...(hasPrices ? [PRICES_TEXT] : [])];
	return texts.length > 0 && <Note>{texts.join(" ")}</Note>;
}
