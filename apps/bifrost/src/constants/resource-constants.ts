import {
	ArmchairIcon,
	AtSignIcon,
	BanknoteIcon,
	BeerIcon,
	BookOpenIcon,
	BrainIcon,
	BriefcaseIcon,
	BuildingIcon,
	CalendarIcon,
	CameraIcon,
	CircleDotIcon,
	ClipboardListIcon,
	ClockIcon,
	CodeIcon,
	CoffeeIcon,
	CoinsIcon,
	CreditCardIcon,
	CrownIcon,
	CupSodaIcon,
	DoorOpenIcon,
	FileTextIcon,
	FlagIcon,
	GiftIcon,
	GlobeIcon,
	HandshakeIcon,
	HeartHandshakeIcon,
	HeartIcon,
	LightbulbIcon,
	type LucideIcon,
	LuggageIcon,
	MailIcon,
	MapPinIcon,
	MegaphoneIcon,
	MessageCircleIcon,
	MessageCircleQuestionIcon,
	MicIcon,
	MonitorIcon,
	NetworkIcon,
	PartyPopperIcon,
	PencilIcon,
	PenLineIcon,
	PizzaIcon,
	PlaneIcon,
	PresentationIcon,
	ReceiptIcon,
	RocketIcon,
	SaladIcon,
	SearchIcon,
	SendIcon,
	ShieldCheckIcon,
	SmileIcon,
	SnowflakeIcon,
	SparklesIcon,
	StarIcon,
	TicketIcon,
	TreePineIcon,
	TriangleAlertIcon,
	TurtleIcon,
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

type Picture = Readonly<{
	label: string;
	main: LucideIcon;
	left: LucideIcon;
	right: LucideIcon;
}>;

const picture = (
	label: string,
	main: LucideIcon,
	left: LucideIcon,
	right: LucideIcon,
): Picture => ({ label, main, left, right });

export const cardPictures = {
	presentation: picture("Presentasjon", PresentationIcon, UsersIcon, MicIcon),
	food: picture("Mat og drikke", PizzaIcon, SaladIcon, CupSodaIcon),
	room: picture("Rom", DoorOpenIcon, MapPinIcon, ArmchairIcon),
	bar: picture("Bar og bonger", BeerIcon, TicketIcon, PartyPopperIcon),
	points: picture("Prikker", CircleDotIcon, ClockIcon, TriangleAlertIcon),
	receipt: picture("Kvittering", ReceiptIcon, CoinsIcon, CreditCardIcon),
	invoice: picture("Faktura", FileTextIcon, SendIcon, BanknoteIcon),
	invitation: picture("Invitasjon", MailIcon, BuildingIcon, CalendarIcon),
	tips: picture("Tips", LightbulbIcon, StarIcon, MessageCircleIcon),
	job: picture("Stilling", BriefcaseIcon, SearchIcon, MegaphoneIcon),
	agreement: picture("Avtale", HandshakeIcon, FileTextIcon, StarIcon),
	social: picture("Sosiale medier", CameraIcon, HeartIcon, MessageCircleIcon),
	christmas: picture("Jul", GiftIcon, TreePineIcon, SnowflakeIcon),
	welcome: picture("Velkommen", SmileIcon, CoffeeIcon, SparklesIcon),
	recruiting: picture("Opptak", UserPlusIcon, ClipboardListIcon, MessageCircleIcon),
	party: picture("Fest", PartyPopperIcon, PizzaIcon, UsersIcon),
	travel: picture("Reise", PlaneIcon, GlobeIcon, LuggageIcon),
	signature: picture("Signatur", PenLineIcon, MailIcon, AtSignIcon),
	support: picture("Trygghet", ShieldCheckIcon, HeartHandshakeIcon, MessageCircleIcon),
	leader: picture("Leder", CrownIcon, FlagIcon, UsersIcon),
	board: picture("Styret", NetworkIcon, CrownIcon, ClipboardListIcon),
	calendar: picture("Kalender", CalendarIcon, ClockIcon, ClipboardListIcon),
	web: picture("Nettside", CodeIcon, GlobeIcon, MonitorIcon),
	pencil: picture("Blyant", PencilIcon, FileTextIcon, LightbulbIcon),
	heart: picture("Hjerte", HeartIcon, SmileIcon, HandshakeIcon),
	question: picture("Spørsmål", MessageCircleQuestionIcon, UsersIcon, LightbulbIcon),
	book: picture("Bok", BookOpenIcon, PencilIcon, LightbulbIcon),
	Brain: picture("Hjerne", BrainIcon, LightbulbIcon, CodeIcon),
	company: picture("Bedrift", BuildingIcon, BriefcaseIcon, HandshakeIcon),
	list: picture("Sjekkliste", ClipboardListIcon, PencilIcon, ClockIcon),
	rocket: picture("Rakett", RocketIcon, StarIcon, SparklesIcon),
	turtle: picture("Skilpadde", TurtleIcon, HeartIcon, StarIcon),
};

export type CardPicture = keyof typeof cardPictures;

export const isCardPicture = (name: string | undefined): name is CardPicture =>
	name !== undefined && Object.hasOwn(cardPictures, name);

type Topic = Readonly<{ description: string; background: StaticImageData; picture: CardPicture }>;

const TOPICS: Readonly<Record<string, Topic>> = {
	Bedpres: {
		description: "Fra første kontakt med bedriften til mat, rom, Escape og prikker.",
		background: bedpres,
		picture: "presentation",
	},
	Bedrifter: {
		description: "Invitasjoner, tips, stillingsannonser og avtaler.",
		background: companies,
		picture: "company",
	},
	Økonomi: {
		description: "Utlegg, Navet-kortet og fakturaer.",
		background: economy,
		picture: "receipt",
	},
	PR: { description: "Sosiale medier og kampanjer.", background: pr, picture: "social" },
	Internt: {
		description: "Opptak, internkvelder, turer og alt for nye interne.",
		background: internal,
		picture: "welcome",
	},
	HR: {
		description: "Når noe er ugreit, og hvem du kan snakke med.",
		background: support,
		picture: "support",
	},
	Styret: { description: "Hva hvert verv gjør, og når.", background: board, picture: "board" },
};

const OTHER_TOPIC: Topic = {
	description: "Ressurser om andre ting.",
	background: other,
	picture: "book",
};

export const resourceTopic = (tag = "") =>
	Object.hasOwn(TOPICS, tag) ? (TOPICS[tag] ?? OTHER_TOPIC) : OTHER_TOPIC;

export function compareTopics(a: string, b: string) {
	const names = Object.keys(TOPICS);
	const place = (tag: string) => (names.includes(tag) ? names.indexOf(tag) : names.length);
	return place(a) - place(b) || a.localeCompare(b, "nb");
}

export const topicPath = (tag: string) => `/resources?tema=${encodeURIComponent(tag)}`;
