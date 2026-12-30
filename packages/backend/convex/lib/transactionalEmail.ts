import { Resend } from "@convex-dev/resend";
import { components } from "../_generated/api";

export const transactionalEmail: Resend = new Resend(components.resend, { testMode: false });
