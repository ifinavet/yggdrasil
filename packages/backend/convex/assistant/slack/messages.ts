import { PROPOSAL_TEXTS } from "@workspace/shared/constants";
import { formatEmailFields } from "@workspace/shared/email";
import { escapeSlack } from "@workspace/shared/slack/alerts";
import type { Infer, ObjectType } from "convex/values";
import type { SlackMessage } from "../../iam/slack";
import { getBifrostOrigin } from "../../lib/origins";
import type { draftView } from "../../mail/drafts";
import { formatChart } from "../chartTools";
import type { Chart, proposalState } from "../schema";
import type { AssistantAnswer } from "../sources";
import { formatButtonValue, type ProposalResponse } from "./requests";

const MAX_MARKDOWN_LENGTH = 11_000;
const MAX_TEXT_LENGTH = 3000;
const MAX_SUMMARY_BLOCKS = 40;
const MAX_CONFIRM_LENGTH = 300;
const SLACK_CONTROL_TEXT = /[<>]|&(?:amp|lt|gt);/;
const CODE_FENCE = "```";
const SENDER_HINT =
	"Vil du endre noe, for eksempel avsenderen, så skriv det til Odin. Da får du et nytt kort.";
const CODE_OR_CITATION = /```[\s\S]*?(?:```|$)|\[(\d+)\](?!\()/g;
const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

type Email = Infer<typeof draftView>;
type Proposal = ObjectType<typeof proposalState> & {
	isStraffepils: boolean;
	destructiveLabel?: string;
	undoDeadline?: number;
	email?: Email;
};

const truncateText = (text: string, limit: number) =>
	text.length > limit ? `${text.slice(0, limit - 1)}…` : text;

const buildLink = (url: string, label: string) =>
	`<${escapeSlack(url).replaceAll("|", "%7C")}|${escapeSlack(label)}>`;

const buildContext = (text: string) => ({
	type: "context",
	elements: [{ type: "mrkdwn", text }],
});

const formatSuperscript = (number: string) =>
	number.replaceAll(/\d/g, (digit) => SUPERSCRIPTS[Number(digit)] ?? digit);

function splitText(text: string, limit: number) {
	const parts: string[] = [];
	let remainingText = text;
	while (remainingText.length > limit) {
		const breaks = ["\n", " "].map((separator) => remainingText.lastIndexOf(separator, limit));
		const end = breaks.find((index) => index > 0) ?? limit;
		parts.push(remainingText.slice(0, end));
		remainingText = remainingText.slice(end).trimStart();
	}
	return remainingText ? [...parts, remainingText] : parts;
}

function splitMarkdown(text: string) {
	let isCodeOpen = false;
	return splitText(text, MAX_MARKDOWN_LENGTH).map((part) => {
		const opened = isCodeOpen ? `${CODE_FENCE}\n${part}` : part;
		isCodeOpen = opened.split(CODE_FENCE).length % 2 === 0;
		return isCodeOpen ? `${opened}\n${CODE_FENCE}` : opened;
	});
}

function buildSourceBlocks(sources: AssistantAnswer["sources"]) {
	const lines = sources.map(({ title, url }, index) => `${index + 1}. ${buildLink(url, title)}`);
	return splitText(lines.join("\n"), MAX_TEXT_LENGTH).map(buildContext);
}

export function buildAnswerMessages({ text, sources }: AssistantAnswer): SlackMessage[] {
	const linkedText = text.replaceAll(CODE_OR_CITATION, (match, number?: string) => {
		const source = number && sources[Number(number) - 1];
		return source ? `[${formatSuperscript(number)}](${source.url})` : match;
	});
	const parts = splitMarkdown(linkedText);
	return parts.map((part, index) => ({
		text: escapeSlack(truncateText(part, MAX_TEXT_LENGTH)),
		blocks: [
			{ type: "markdown", text: part },
			...(index === parts.length - 1 ? buildSourceBlocks(sources) : []),
		],
	}));
}

export function buildChartMessage(chart: Chart): SlackMessage {
	const { kind, title, unit, series, points } = chart;
	const text = escapeSlack(formatChart(chart));
	if (kind === "grid" || points.some(({ values }) => values.includes(null))) return { text };
	const block = {
		type: "data_visualization",
		title,
		chart: {
			type: kind,
			series: series.map((name, index) => ({
				name,
				data: points.map(({ label, values }) => ({ label, value: values[index] })),
			})),
			axis_config: {
				categories: points.map(({ label }) => label),
				...(unit && { y_label: unit }),
			},
		},
	};
	return { text, blocks: [block] };
}

const buildPlainText = (text: string) => ({ type: "plain_text", text });

const canShowExactly = (text: string) =>
	text.length <= MAX_TEXT_LENGTH && !SLACK_CONTROL_TEXT.test(text);

const getEmailTexts = (email: Email) => [
	formatEmailFields({ ...email, from: email.from.replace(/ <(.+)>$/, " ($1)") }),
	email.text,
];

const isWholeInSlack = (email: Email) => getEmailTexts(email).every(canShowExactly);

const buildEmailBlocks = (email: Email) =>
	isWholeInSlack(email)
		? getEmailTexts(email).map((text) => ({
				type: "section",
				expand: true,
				text: { ...buildPlainText(text), emoji: false },
			}))
		: [];

const createButtonBuilder =
	({ cardVersion }: Proposal, proposalId: string) =>
	(response: ProposalResponse, label: string) => ({
		type: "button",
		action_id: response,
		value: formatButtonValue(proposalId, cardVersion),
		text: buildPlainText(label),
	});

function buildConfirmButton(proposal: Proposal, proposalId: string) {
	const { card, isStraffepils, destructiveLabel, email } = proposal;
	const buildButton = createButtonBuilder(proposal, proposalId);
	const confirmLabel = email ? PROPOSAL_TEXTS.sendEmail : PROPOSAL_TEXTS.confirm;
	if (!isStraffepils)
		return {
			...buildButton("confirm", destructiveLabel ?? confirmLabel),
			style: destructiveLabel ? "danger" : "primary",
		};
	return {
		...buildButton("confirm", "Gi straffepils"),
		style: "danger",
		confirm: {
			title: buildPlainText("Gi straffepils?"),
			text: buildPlainText(truncateText(card.title, MAX_CONFIRM_LENGTH)),
			confirm: buildPlainText("Gi straffepils"),
			deny: buildPlainText(PROPOSAL_TEXTS.cancel),
			style: "danger",
		},
	};
}

const buildAssistantHint = () =>
	`⚠️ Slack kan ikke vise hele e-posten, så den kan ikke sendes herfra. ${buildLink(new URL("/assistant", getBifrostOrigin()).href, "Åpne Spør Odin")} og finn denne samtalen for å lese og sende den.`;

function buildOpenBlocks(proposal: Proposal, proposalId: string) {
	const { isOutdated, email } = proposal;
	const canConfirm = !email || isWholeInSlack(email);
	return [
		...(isOutdated ? [buildContext(`⚠️ ${PROPOSAL_TEXTS.outdated}`)] : []),
		...(email ? [buildContext(canConfirm ? SENDER_HINT : buildAssistantHint())] : []),
		{
			type: "actions",
			elements: [
				...(canConfirm ? [buildConfirmButton(proposal, proposalId)] : []),
				createButtonBuilder(proposal, proposalId)("cancel", PROPOSAL_TEXTS.cancel),
			],
		},
	];
}

function buildStatusBlocks(proposal: Proposal, proposalId: string) {
	const { card, status, isStraffepils, undoDeadline = 0, email } = proposal;
	const buildButton = createButtonBuilder(proposal, proposalId);
	if (status === "open") return buildOpenBlocks(proposal, proposalId);
	if (status !== "done") return [buildContext(PROPOSAL_TEXTS.cancelled)];
	if (email)
		return [buildContext(`${email.delivery?.hasFailed ? "⚠️" : "✅"} ${email.delivery?.label}`)];
	const link = buildLink(new URL(card.path, getBifrostOrigin()).href, "Åpne i Bifrost");
	return [
		buildContext(
			`✅ ${isStraffepils ? PROPOSAL_TEXTS.straffepilsGiven : PROPOSAL_TEXTS.saved}  ${link}`,
		),
		...(isStraffepils || Date.now() < undoDeadline
			? [{ type: "actions", elements: [buildButton("undo", `↩️ ${PROPOSAL_TEXTS.undo}`)] }]
			: []),
	];
}

export function buildProposalMessage(
	proposal: Proposal,
	proposalId: string,
	problem?: string,
): SlackMessage {
	const { title } = proposal.card;
	const changes = proposal.email ? [] : proposal.card.changes;
	const lines = changes.map(({ label, from, to }) => {
		const change = from ? `${from} → ${to}` : to;
		return `*${escapeSlack(label)}:* ${escapeSlack(change)}`;
	});
	const summary = [`*${escapeSlack(title)}*`, ...lines].join("\n");
	const summaryParts = splitText(summary, MAX_TEXT_LENGTH);
	return {
		text: escapeSlack(title),
		blocks: [
			...summaryParts.slice(0, MAX_SUMMARY_BLOCKS).map((text) => ({
				type: "section",
				text: { type: "mrkdwn", text },
			})),
			...(summaryParts.length > MAX_SUMMARY_BLOCKS
				? [buildContext("⚠️ Teksten er for lang for Slack. Les resten i Spør Odin i Bifrost.")]
				: []),
			...(proposal.email ? buildEmailBlocks(proposal.email) : []),
			...(problem ? [buildContext(`⚠️ ${escapeSlack(problem)}`)] : []),
			...buildStatusBlocks(proposal, proposalId),
		],
	};
}
