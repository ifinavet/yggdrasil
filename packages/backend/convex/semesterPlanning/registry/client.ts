import { ConvexError, type Infer } from "convex/values";
import type { blockedReason, brregSnapshotAtSubmission } from "../schema";
import { BLOCKED_MESSAGES, REGISTRY_UNAVAILABLE_MESSAGE } from "./messages";

const BRREG_UNITS_URL = "https://data.brreg.no/enhetsregisteret/api/enheter";
const REGISTRY_TIMEOUT_MS = 8000;
const BRREG_SEARCH_LIMIT = 10;

type BrregSnapshot = Infer<typeof brregSnapshotAtSubmission>;

export type BlockedReason = Infer<typeof blockedReason>;

type BrregLookup =
	| { status: "found"; snapshot: BrregSnapshot; blockedReason: BlockedReason | null }
	| { status: "not_found" };

export type BrregHit = {
	orgNumber: string;
	name: string;
	organizationForm: string;
	city?: string;
	blockedReason?: BlockedReason;
};

export class RegistryUnavailableError extends Error {}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readText(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function readRegistryCode(value: unknown): { code: string; description: string } | undefined {
	if (!isObject(value)) return undefined;
	const code = readText(value.kode);
	const description = readText(value.beskrivelse);
	return code && description ? { code, description } : undefined;
}

async function getJson(url: string): Promise<{ status: number; body: unknown }> {
	let response: Response;
	try {
		response = await fetch(url, {
			headers: { accept: "application/json" },
			signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
		});
	} catch (error) {
		throw new RegistryUnavailableError(`Request to ${url} failed: ${String(error)}`);
	}

	const body: unknown = await response.json().catch(() => null);
	return { status: response.status, body };
}

function findBlockedReason(unit: JsonObject): BlockedReason | null {
	if (readText(unit.slettedato)) return "deleted";
	if (unit.konkurs === true) return "bankrupt";
	if (unit.underAvvikling === true || unit.underTvangsavviklingEllerTvangsopplosning === true) {
		return "liquidation";
	}
	return null;
}

function toBrregSnapshot(unit: JsonObject, fetchedAt: number): BrregSnapshot {
	const address = isObject(unit.forretningsadresse) ? unit.forretningsadresse : undefined;
	const addressLines = Array.isArray(address?.adresse)
		? address.adresse.filter((line): line is string => typeof line === "string" && line !== "")
		: [];
	const employeeCount = typeof unit.antallAnsatte === "number" ? unit.antallAnsatte : undefined;
	const organizationForm = readRegistryCode(unit.organisasjonsform) ?? {
		code: "",
		description: "",
	};
	const industry = readRegistryCode(unit.naeringskode1);
	const postalCode = readText(address?.postnummer);
	const city = readText(address?.poststed);
	const countryCode = readText(address?.landkode);
	const website = readText(unit.hjemmeside);

	return {
		name: readText(unit.navn) ?? "",
		organizationForm,
		...(address
			? {
					businessAddress: {
						addressLines,
						...(postalCode ? { postalCode } : {}),
						...(city ? { city } : {}),
						...(countryCode ? { countryCode } : {}),
					},
				}
			: {}),
		...(industry ? { industry } : {}),
		...(website ? { website } : {}),
		...(employeeCount !== undefined ? { employeeCount } : {}),
		fetchedAt,
	};
}

export async function fetchBrregUnit(orgNumber: string, now: number): Promise<BrregLookup> {
	const { status, body } = await getJson(`${BRREG_UNITS_URL}/${orgNumber}`);

	if (status === 404) return { status: "not_found" };
	if (status === 410) {
		const unit = isObject(body) ? body : {};
		return { status: "found", snapshot: toBrregSnapshot(unit, now), blockedReason: "deleted" };
	}
	if (status !== 200 || !isObject(body)) {
		throw new RegistryUnavailableError(`brreg answered ${status} for ${orgNumber}`);
	}

	return {
		status: "found",
		snapshot: toBrregSnapshot(body, now),
		blockedReason: findBlockedReason(body),
	};
}

export async function requireActiveBrregUnit(
	orgNumber: string,
	now: number,
): Promise<BrregSnapshot> {
	let lookup: BrregLookup;
	try {
		lookup = await fetchBrregUnit(orgNumber, now);
	} catch (error) {
		if (error instanceof RegistryUnavailableError) {
			throw new ConvexError(REGISTRY_UNAVAILABLE_MESSAGE);
		}
		throw error;
	}
	if (lookup.status === "not_found") {
		throw new ConvexError("Fant ikke bedriften i Enhetsregisteret.");
	}
	if (lookup.blockedReason) throw new ConvexError(BLOCKED_MESSAGES[lookup.blockedReason]);
	return lookup.snapshot;
}

export async function searchBrregUnits(name: string): Promise<BrregHit[]> {
	const params = new URLSearchParams({ navn: name, size: String(BRREG_SEARCH_LIMIT) });
	const { status, body } = await getJson(`${BRREG_UNITS_URL}?${params}`);
	if (status !== 200 || !isObject(body)) {
		throw new RegistryUnavailableError(`brreg search answered ${status}`);
	}

	const embedded = isObject(body._embedded) ? body._embedded : {};
	const units = Array.isArray(embedded.enheter) ? embedded.enheter.filter(isObject) : [];

	return units.flatMap((unit) => {
		const orgNumber = readText(unit.organisasjonsnummer);
		const name = readText(unit.navn);
		if (!orgNumber || !name) return [];

		const address = isObject(unit.forretningsadresse) ? unit.forretningsadresse : undefined;
		const city = readText(address?.poststed);
		const blockedReason = findBlockedReason(unit);

		return [
			{
				orgNumber,
				name,
				organizationForm: readRegistryCode(unit.organisasjonsform)?.description ?? "",
				...(city ? { city } : {}),
				...(blockedReason ? { blockedReason } : {}),
			},
		];
	});
}
