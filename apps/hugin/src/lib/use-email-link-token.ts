"use client";
import { readEmailLinkToken } from "./email-link-token";
import { useLocationHash } from "./use-location-hash";

export function useEmailLinkToken() {
	const hash = useLocationHash(null);
	return hash === null ? undefined : readEmailLinkToken(hash);
}
