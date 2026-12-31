"use node";

import mammoth from "mammoth";
import { extractText } from "unpdf";

export const readWordText = async (file: ArrayBuffer) =>
	(await mammoth.extractRawText({ buffer: Buffer.from(file) })).value;

export const readPdfText = async (file: ArrayBuffer) =>
	(await extractText(new Uint8Array(file), { mergePages: true })).text;
