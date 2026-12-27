import type { Doc } from "../_generated/dataModel";

type Name = Pick<Doc<"users">, "firstName" | "lastName">;

export const PENDING_NAME = "Pending...";

export const fullName = ({ firstName, lastName }: Name) =>
	`${firstName.trim()} ${lastName.trim()}`.trim();

export const hasName = (name: Name) => fullName(name) !== "" && name.firstName !== PENDING_NAME;
