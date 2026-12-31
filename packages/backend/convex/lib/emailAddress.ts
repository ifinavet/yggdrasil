const UNSAFE_NAME = /[<>"\\,;:@()[\]\p{C}\p{Z}]+/gu;

export const formatEmailAddress = (name: string, address: string) =>
	`${name.replaceAll(UNSAFE_NAME, " ").trim()} <${address}>`;
