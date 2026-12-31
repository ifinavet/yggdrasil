import {
	BeerIcon,
	BookOpenIcon,
	BriefcaseIcon,
	BuildingIcon,
	CalendarCheckIcon,
	CameraIcon,
	ClipboardListIcon,
	CoinsIcon,
	CrownIcon,
	DoorOpenIcon,
	FileTextIcon,
	GavelIcon,
	GiftIcon,
	GlobeIcon,
	HandshakeIcon,
	HeartHandshakeIcon,
	LightbulbIcon,
	MailPlusIcon,
	MegaphoneIcon,
	MessageCircleQuestionIcon,
	NetworkIcon,
	PartyPopperIcon,
	PizzaIcon,
	PlaneIcon,
	PresentationIcon,
	ReceiptIcon,
	ShieldCheckIcon,
	SignatureIcon,
	SproutIcon,
	TriangleAlertIcon,
	UserPlusIcon,
	UsersIcon,
} from "lucide-react";
import { createFolderArt, type FolderArt } from "@/lib/folder-art";

export const cardIcons = {
	presentation: { label: "Presentasjon", Icon: PresentationIcon },
	food: { label: "Mat og drikke", Icon: PizzaIcon },
	room: { label: "Rom", Icon: DoorOpenIcon },
	bar: { label: "Bar og bonger", Icon: BeerIcon },
	warning: { label: "Prikker og advarsler", Icon: TriangleAlertIcon },
	question: { label: "Spørsmål", Icon: MessageCircleQuestionIcon },
	receipt: { label: "Kvittering", Icon: ReceiptIcon },
	invoice: { label: "Faktura", Icon: FileTextIcon },
	money: { label: "Økonomi", Icon: CoinsIcon },
	invitation: { label: "Invitasjon", Icon: MailPlusIcon },
	tips: { label: "Tips", Icon: LightbulbIcon },
	job: { label: "Stilling", Icon: BriefcaseIcon },
	agreement: { label: "Avtale", Icon: HandshakeIcon },
	company: { label: "Bedrift", Icon: BuildingIcon },
	social: { label: "Sosiale medier", Icon: CameraIcon },
	campaign: { label: "Kampanje", Icon: MegaphoneIcon },
	gift: { label: "Gave", Icon: GiftIcon },
	new: { label: "Ny", Icon: SproutIcon },
	people: { label: "Folk", Icon: UsersIcon },
	recruiting: { label: "Opptak", Icon: UserPlusIcon },
	party: { label: "Fest", Icon: PartyPopperIcon },
	travel: { label: "Reise", Icon: PlaneIcon },
	signature: { label: "Signatur", Icon: SignatureIcon },
	safety: { label: "Trygghet", Icon: ShieldCheckIcon },
	support: { label: "Støtte", Icon: HeartHandshakeIcon },
	leader: { label: "Leder", Icon: CrownIcon },
	board: { label: "Styret", Icon: NetworkIcon },
	meeting: { label: "Møte", Icon: GavelIcon },
	calendar: { label: "Kalender", Icon: CalendarCheckIcon },
	web: { label: "Nettside", Icon: GlobeIcon },
	list: { label: "Sjekkliste", Icon: ClipboardListIcon },
	book: { label: "Bok", Icon: BookOpenIcon },
};

export type CardIcon = keyof typeof cardIcons;

export const isCardIcon = (name: string | undefined): name is CardIcon =>
	name !== undefined && Object.hasOwn(cardIcons, name);

type FolderDetails = Readonly<{ description: string; art: FolderArt; icon: CardIcon }>;

const FOLDERS: Readonly<Record<string, FolderDetails>> = {
	Bedpres: {
		description: "Fra første kontakt med bedriften til mat, rom, Escape og prikker.",
		art: { hue: 264, wave: "arch" },
		icon: "presentation",
	},
	Bedrifter: {
		description: "Invitasjoner, tips, stillingsannonser og avtaler.",
		art: { hue: 232, wave: "swell" },
		icon: "company",
	},
	Økonomi: {
		description: "Utlegg, Navet-kortet og fakturaer.",
		art: { hue: 165, wave: "rise" },
		icon: "money",
	},
	PR: {
		description: "Sosiale medier og kampanjer.",
		art: { hue: 350, wave: "ripple" },
		icon: "campaign",
	},
	Internt: {
		description: "Opptak, internkvelder, turer og alt for nye interne.",
		art: { hue: 62, wave: "bowl" },
		icon: "people",
	},
	HR: {
		description: "Når noe er ugreit, og hvem du kan snakke med.",
		art: { hue: 25, wave: "slope" },
		icon: "support",
	},
	Styret: {
		description: "Hva hvert verv gjør, og når.",
		art: { hue: 298, wave: "peak" },
		icon: "board",
	},
};

export function getFolderDetails(name: string): FolderDetails {
	const folder = Object.hasOwn(FOLDERS, name) ? FOLDERS[name] : undefined;
	return (
		folder ?? { description: "Ressurser om andre ting.", art: createFolderArt(name), icon: "book" }
	);
}

export const folderNames = Object.keys(FOLDERS);

export function compareFolders(a: string, b: string) {
	const getFolderRank = (name: string) =>
		folderNames.includes(name) ? folderNames.indexOf(name) : folderNames.length;
	return getFolderRank(a) - getFolderRank(b) || a.localeCompare(b, "nb");
}

export const getFolderPath = (name: string) => `/resources?mappe=${encodeURIComponent(name)}`;
