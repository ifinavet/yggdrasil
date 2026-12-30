import { PROPOSAL_TEXTS } from "@workspace/shared/constants";
import { escapeSlack } from "@workspace/shared/slack/alerts";
import { formatFigure } from "@workspace/shared/utils";
import type { ObjectType } from "convex/values";
import type { SlackMessage } from "../../iam/slack";
import { getBifrostOrigin } from "../../lib/origins";
import type { Chart, proposalState } from "../schema";
import type { AssistantAnswer } from "../sources";
import { formatButtonValue, type ProposalResponse } from "./requests";

const MAX_MARKDOWN_LENGTH = 11_000;
const MAX_TEXT_LENGTH = 3000;
const MAX_CONFIRM_LENGTH = 300;
const CODE_FENCE = "```";
const CODE_OR_CITATION = /```[\s\S]*?(?:```|$)|\[(\d+)\](?!\()/g;
const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

type Proposal = ObjectType<typeof proposalState> & { isStraffepils: boolean };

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
	let rest = text;
	while (rest.length > limit) {
		const breaks = ["\n", " "].map((separator) => rest.lastIndexOf(separator, limit));
		const end = breaks.find((index) => index > 0) ?? limit;
		parts.push(rest.slice(0, end));
		rest = rest.slice(end).trimStart();
	}
	return rest ? [...parts, rest] : parts;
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

export function buildChartMessage({ kind, title, unit, series, points }: Chart): SlackMessage {
	const lines = points.map(({ label, values }) => {
		const figures = values.map((value, index) => {
			const figure = value === null ? "mangler tall" : formatFigure(value, unit);
			return series.length > 1 ? `${series[index]} ${figure}` : figure;
		});
		return `${label}: ${figures.join(", ")}`;
	});
	const drawnPoints = points.filter(({ values }) => !values.includes(null));
	const missingLabels = points
		.filter(({ values }) => values.includes(null))
		.map(({ label }) => label);
	const chartBlock = {
		type: "data_visualization",
		title,
		chart: {
			type: kind,
			series: series.map((name, index) => ({
				name,
				data: drawnPoints.map(({ label, values }) => ({ label, value: values[index] })),
			})),
			axis_config: {
				categories: drawnPoints.map(({ label }) => label),
				...(unit && { y_label: unit }),
			},
		},
	};
	const text = escapeSlack([title, ...lines].join("\n"));
	if (drawnPoints.length === 0) return { text };
	const notes =
		missingLabels.length > 0
			? [buildContext(escapeSlack(`Mangler tall for ${missingLabels.join(", ")}`))]
			: [];
	return { text, blocks: [chartBlock, ...notes] };
}

const buildPlainText = (text: string) => ({ type: "plain_text", text });

const createButtonBuilder =
	({ cardVersion }: Proposal, proposalId: string) =>
	(response: ProposalResponse, label: string) => ({
		type: "button",
		action_id: response,
		value: formatButtonValue(proposalId, cardVersion),
		text: buildPlainText(label),
	});

function buildConfirmButton(proposal: Proposal, proposalId: string) {
	const { card, isStraffepils } = proposal;
	const buildButton = createButtonBuilder(proposal, proposalId);
	if (!isStraffepils)
		return { ...buildButton("confirm", PROPOSAL_TEXTS.confirm), style: "primary" };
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

function buildStatusBlocks(proposal: Proposal, proposalId: string) {
	const { card, status, isOutdated, isStraffepils } = proposal;
	const buildButton = createButtonBuilder(proposal, proposalId);
	if (status === "open")
		return [
			...(isOutdated ? [buildContext(`⚠️ ${PROPOSAL_TEXTS.outdated}`)] : []),
			{
				type: "actions",
				elements: [
					buildConfirmButton(proposal, proposalId),
					buildButton("cancel", PROPOSAL_TEXTS.cancel),
				],
			},
		];
	if (status !== "done") return [buildContext(PROPOSAL_TEXTS.cancelled)];
	const link = buildLink(new URL(card.path, getBifrostOrigin()).href, "Åpne i Bifrost");
	return [
		buildContext(
			`✅ ${isStraffepils ? PROPOSAL_TEXTS.straffepilsGiven : PROPOSAL_TEXTS.saved}  ${link}`,
		),
		...(isStraffepils
			? [{ type: "actions", elements: [buildButton("undoStraffepils", PROPOSAL_TEXTS.undo)] }]
			: []),
	];
}

export function buildProposalMessage(
	proposal: Proposal,
	proposalId: string,
	problem?: string,
): SlackMessage {
	const { title, changes } = proposal.card;
	const lines = changes.map(({ label, from, to }) => {
		const change = from ? `${from} → ${to}` : to;
		return `*${escapeSlack(label)}:* ${escapeSlack(change)}`;
	});
	const summary = [`*${escapeSlack(title)}*`, ...lines].join("\n");
	return {
		text: escapeSlack(title),
		blocks: [
			...splitText(summary, MAX_TEXT_LENGTH).map((text) => ({
				type: "section",
				text: { type: "mrkdwn", text },
			})),
			...(problem ? [buildContext(`⚠️ ${escapeSlack(problem)}`)] : []),
			...buildStatusBlocks(proposal, proposalId),
		],
	};
}
