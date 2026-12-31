import { INFO_EMAIL } from "@workspace/shared/constants/contact";

const UNSAFE_NAME = /[<>"\\,;:@()[\]\p{C}\p{Z}]+/gu;

export const formatEmailAddress = (name: string, address: string) =>
	`${name.replaceAll(UNSAFE_NAME, " ").trim()} <${address}>`;

export const NAVET_SENDER = formatEmailAddress("Navet", INFO_EMAIL);
