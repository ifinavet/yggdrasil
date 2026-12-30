import { z } from "zod";
import data from "./fillers.json";

const texts = z.array(z.string());
const topic = z.tuple([z.string(), texts, texts]);
const passage = z.tuple([z.string(), z.string()]);

export type Topic = z.infer<typeof topic>;

export const FILLERS = z
	.object({
		boardTopics: z.array(topic),
		nynorskTopics: z.array(topic),
		englishTopics: z.array(topic),
		assemblyTopics: z.array(topic),
		companyNames: texts,
		companyTemplates: z.array(
			z.object({ folder: z.string(), title: z.string(), text: z.string() }),
		),
		groupNames: texts,
		groupPassages: texts,
		eventFillers: z.array(passage),
		ruleFillers: z.array(passage),
		contractFillers: z.array(passage),
		resourceFillers: z.array(passage),
	})
	.parse(data);
