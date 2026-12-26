import {
	BIFROST_LOCAL_URL,
	BIFROST_URL,
	HUGIN_LOCAL_URL,
	HUGIN_URL,
	MIDGARD_LOCAL_URL,
	MIDGARD_URL,
} from "@workspace/shared/constants";
import { isLocalDevelopment } from "../auth/local";

export function bifrostOrigin(): string {
	return isLocalDevelopment() ? BIFROST_LOCAL_URL : BIFROST_URL;
}

export function huginOrigin(): string {
	return isLocalDevelopment() ? HUGIN_LOCAL_URL : HUGIN_URL;
}

export function midgardOrigin(): string {
	return isLocalDevelopment() ? MIDGARD_LOCAL_URL : MIDGARD_URL;
}
