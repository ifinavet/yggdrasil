import { z } from "zod";
import { isIsoDate } from "../time";
import { buildTextSchema } from "../validation";

export const SPONSOR_BASIS_MAX_LENGTH = 500;

const BASIS_MESSAGE =
	"Oppgi hva startdatoen bygger på, for eksempel avtalen og datoen den ble signert.";

export const sponsorStartSchema = z.object({
	startDate: z.string().refine(isIsoDate, "Velg en gyldig startdato."),
	basis: buildTextSchema(SPONSOR_BASIS_MAX_LENGTH, BASIS_MESSAGE).min(5, BASIS_MESSAGE),
});
