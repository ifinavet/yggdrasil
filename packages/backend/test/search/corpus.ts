import { AREAS } from "../../convex/assistant/scope";
import {
	ASSEMBLY_TOPICS,
	BOARD_TOPICS,
	COMPANY_NAMES,
	COMPANY_TEMPLATES,
	CONTRACT_FILLERS,
	ENGLISH_TOPICS,
	EVENT_FILLERS,
	GROUP_NAMES,
	GROUP_PASSAGES,
	NYNORSK_TOPICS,
	RESOURCE_FILLERS,
	RULE_FILLERS,
	type Topic,
} from "./fillers";
import { SUBJECTS } from "./subjects";
import type { Collection, Document, Subject } from "./types";

const SEED = 20261230;
const BOARD_MEETINGS = 100;
const GROUP_SEMESTERS = ["Høst 2024", "Vår 2025", "Høst 2025", "Vår 2026"];
const FIRST_MEETING = Date.parse("2022-01-12T15:00:00Z");
const MEETING_INTERVAL_MS = 17 * 24 * 60 * 60 * 1000;
const LONG_DOCUMENT_INTERVAL = 10;

function createRandom(seed: number) {
	let state = seed;
	return (limit: number) => {
		state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
		return Math.floor((state / 2 ** 32) * limit);
	};
}

type Random = ReturnType<typeof createRandom>;

const pickItem = <Item>(items: readonly Item[], random: Random) =>
	items[random(items.length)] as Item;

function shuffleItems<Item>(items: readonly Item[], random: Random) {
	const shuffled = [...items];
	for (let last = shuffled.length - 1; last > 0; last--) {
		const swapIndex = random(last + 1);
		[shuffled[last], shuffled[swapIndex]] = [shuffled[swapIndex] as Item, shuffled[last] as Item];
	}
	return shuffled;
}

const fillSlots = (text: string, random: Random, company = "") =>
	text
		.replaceAll("{bedrift}", company)
		.replaceAll("{kr}", () => String((random(60) + 5) * 100))
		.replaceAll("{antall}", () => String(random(70) + 12))
		.replaceAll("{uke}", () => String(random(50) + 1));

const LANGUAGES = {
	bokmål: {
		topics: BOARD_TOPICS,
		decision: "Vedtak",
		opening:
			"Til stede: leder, nestleder, økonomiansvarlig og fire gruppeledere\nReferent: sekretær",
		closing: "Eventuelt\nIngen saker. Møtet ble hevet klokka 18.",
	},
	nynorsk: {
		topics: NYNORSK_TOPICS,
		decision: "Vedtak",
		opening:
			"Til stades: leiar, nestleiar, økonomiansvarleg og tre gruppeleiarar\nReferent: sekretær",
		closing: "Eventuelt\nIngen saker. Møtet vart heva klokka 18.",
	},
	english: {
		topics: ENGLISH_TOPICS,
		decision: "Decision",
		opening: "Present: chair, vice chair, treasurer and three team leaders\nMinutes: secretary",
		closing: "Any other business\nNone. The meeting ended at 18.",
	},
} as const;

type Language = keyof typeof LANGUAGES;

const buildCase = ([title, backgrounds, decisions]: Topic, decision: string, random: Random) =>
	`${title}\n${fillSlots(pickItem(backgrounds, random), random)}\n${decision}: ${fillSlots(pickItem(decisions, random), random)}`;

const buildFullCase = ([title, backgrounds, decisions]: Topic, decision: string, random: Random) =>
	[
		title,
		...backgrounds,
		"Flere i styret tok ordet, og saken ble diskutert grundig før avstemningen.",
		...decisions.map((text) => `${decision}: ${text}`),
	]
		.map((line) => fillSlots(line, random))
		.join("\n");

function insertItem<Item>(items: readonly Item[], item: Item, random: Random) {
	const index = random(items.length + 1);
	return [...items.slice(0, index), item, ...items.slice(index)];
}

function getMeetingLanguage(index: number, subject?: Subject): Language {
	if (subject) return / ikkje | vere /.test(subject.text) ? "nynorsk" : "bokmål";
	if (index % 12 === 5) return "nynorsk";
	return index % 25 === 7 ? "english" : "bokmål";
}

const listSubjects = (collection: Collection) =>
	SUBJECTS.filter((subject) => subject.collection === collection);

const buildDocument = (
	subject: Pick<Subject, "id" | "collection" | "title" | "folder" | "text">,
	modifiedAt: number,
): Document => ({
	id: subject.id,
	collection: subject.collection,
	title: subject.title,
	path:
		subject.collection === "resources"
			? ""
			: [AREAS[subject.collection], subject.folder].filter(Boolean).join("/"),
	text: subject.text,
	modifiedAt,
});

function buildBoardMinutes(random: Random): Document[] {
	const subjects = listSubjects("boardMeetings");
	const slots: (Subject | undefined)[] = [...subjects];
	slots.length = BOARD_MEETINGS;
	return shuffleItems(Array.from(slots), random).map((subject, index) => {
		const heldAt = FIRST_MEETING + index * MEETING_INTERVAL_MS;
		const day = new Date(heldAt).toISOString().slice(0, 10);
		const { topics, decision, opening, closing } = LANGUAGES[getMeetingLanguage(index, subject)];
		const isLong = index % LONG_DOCUMENT_INTERVAL === 3;
		const build = isLong ? buildFullCase : buildCase;
		const cases = shuffleItems(topics, random)
			.slice(0, isLong ? topics.length : 3 + random(4))
			.map((topic) => build(topic, decision, random));
		const items = subject ? insertItem(cases, `${subject.title}\n${subject.text}`, random) : cases;
		return buildDocument(
			{
				id: subject?.id ?? `board-${index}`,
				collection: "boardMeetings",
				title: `Styremøte ${day}`,
				folder: day.slice(0, 4),
				text: [opening, ...items.map((item, order) => `${order + 1}. ${item}`), closing].join(
					"\n\n",
				),
			},
			heldAt,
		);
	});
}

function buildAssemblyMinutes(random: Random): Document[] {
	const subjects = listSubjects("assemblies");
	const fillers = Array.from({ length: 12 }, (_, index) => {
		const year = String(2026 - Math.floor(index / 2));
		const kind = index % 2 === 0 ? "ekstraordinær" : "forberedende";
		return {
			id: `assembly-${index}`,
			collection: "assemblies" as const,
			title: `Referat ${kind} generalforsamling ${year}`,
			folder: year,
			text: undefined,
		};
	});
	return [...subjects, ...fillers].map((assembly, index) => {
		const cases = ASSEMBLY_TOPICS.map((topic) => buildCase(topic, "Vedtak", random));
		const items = assembly.text ? insertItem(cases, assembly.text, random) : cases;
		return buildDocument(
			{ ...assembly, text: items.join("\n\n") },
			FIRST_MEETING + index * MEETING_INTERVAL_MS,
		);
	});
}

const buildCompanyNotes = (random: Random) =>
	COMPANY_TEMPLATES.flatMap(({ folder, title, text }) =>
		COMPANY_NAMES.map((company) => ({
			id: `company-${folder}-${company}`,
			collection: "companies" as const,
			title: fillSlots(title, random, company),
			folder,
			text: fillSlots(text, random, company),
		})),
	);

const buildGroupNotes = (random: Random) =>
	GROUP_NAMES.flatMap((group) =>
		GROUP_SEMESTERS.map((semester, index) => ({
			id: `group-${group}-${semester}`,
			collection: "groups" as const,
			title: `Notat ${group} ${semester}`,
			folder: group,
			text: shuffleItems(GROUP_PASSAGES, random)
				.slice(0, index === 0 ? GROUP_PASSAGES.length : 5)
				.map((passage) => fillSlots(passage, random))
				.join("\n\n"),
		})),
	);

const buildFillers = (
	collection: Collection,
	fillers: readonly (readonly [title: string, text: string])[],
	folder?: string,
) =>
	fillers.map(([title, text], index) => ({
		id: `${collection}-${index}`,
		collection,
		title,
		folder,
		text,
	}));

export function buildCorpus(): Document[] {
	const random = createRandom(SEED);
	const minutes = [...buildBoardMinutes(random), ...buildAssemblyMinutes(random)];
	const drafts = [
		...SUBJECTS.filter(
			({ collection }) => collection !== "boardMeetings" && collection !== "assemblies",
		),
		...buildCompanyNotes(random),
		...buildGroupNotes(random),
		...buildFillers("events", EVENT_FILLERS, "Mal oppgaver"),
		...buildFillers("rules", RULE_FILLERS, "Vedtekter"),
		...buildFillers("contracts", CONTRACT_FILLERS, "Kontrakter"),
		...buildFillers("resources", RESOURCE_FILLERS),
	];
	return [
		...minutes,
		...shuffleItems(drafts, random).map((draft, index) =>
			buildDocument(draft, FIRST_MEETING + index * MEETING_INTERVAL_MS),
		),
	];
}

const convertLine = (line: string) => {
	if (line.startsWith("## ")) return `<h2>${line.slice(3)}</h2>`;
	return line.startsWith("- ") ? `<ul><li>${line.slice(2)}</li></ul>` : `<p>${line}</p>`;
};

export const convertToHtml = (text: string) =>
	text.split("\n").filter(Boolean).map(convertLine).join("").replaceAll("</ul><ul>", "");
