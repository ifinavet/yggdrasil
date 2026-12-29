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
import type { StaticImageData } from "next/image";
import bedpres from "@/assets/resources/bedpres.webp";
import board from "@/assets/resources/board.webp";
import companies from "@/assets/resources/companies.webp";
import economy from "@/assets/resources/economy.webp";
import internal from "@/assets/resources/internal.webp";
import other from "@/assets/resources/other.webp";
import pr from "@/assets/resources/pr.webp";
import support from "@/assets/resources/support.webp";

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

type Topic = Readonly<{ description: string; background: StaticImageData; icon: CardIcon }>;

const TOPICS: Readonly<Record<string, Topic>> = {
	Bedpres: {
		description: "Fra første kontakt med bedriften til mat, rom, Escape og prikker.",
		background: bedpres,
		icon: "presentation",
	},
	Bedrifter: {
		description: "Invitasjoner, tips, stillingsannonser og avtaler.",
		background: companies,
		icon: "company",
	},
	Økonomi: {
		description: "Utlegg, Navet-kortet og fakturaer.",
		background: economy,
		icon: "money",
	},
	PR: { description: "Sosiale medier og kampanjer.", background: pr, icon: "campaign" },
	Internt: {
		description: "Opptak, internkvelder, turer og alt for nye interne.",
		background: internal,
		icon: "people",
	},
	HR: {
		description: "Når noe er ugreit, og hvem du kan snakke med.",
		background: support,
		icon: "support",
	},
	Styret: { description: "Hva hvert verv gjør, og når.", background: board, icon: "board" },
};

const OTHER_TOPIC: Topic = {
	description: "Ressurser om andre ting.",
	background: other,
	icon: "book",
};

export const resourceTopic = (tag = "") =>
	Object.hasOwn(TOPICS, tag) ? (TOPICS[tag] ?? OTHER_TOPIC) : OTHER_TOPIC;

export const topicNames = Object.keys(TOPICS);

export function compareTopics(a: string, b: string) {
	const place = (tag: string) =>
		topicNames.includes(tag) ? topicNames.indexOf(tag) : topicNames.length;
	return place(a) - place(b) || a.localeCompare(b, "nb");
}

export const topicPath = (tag: string) => `/resources?tema=${encodeURIComponent(tag)}`;
