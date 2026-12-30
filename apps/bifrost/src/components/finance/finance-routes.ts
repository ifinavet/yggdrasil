import type { Id } from "@workspace/backend/convex/dataModel";
import { buildInvoicePath, FINANCE_PATH } from "@workspace/shared/constants/urls";

export const FINANCE_ROUTES = {
	overview: FINANCE_PATH,
	invoice: buildInvoicePath,
	sentInvoices: `${FINANCE_PATH}?status=sent`,
	prices: `${FINANCE_PATH}?panel=prices`,
	newProduct: `${FINANCE_PATH}/products/new`,
	eventTagging: `${FINANCE_PATH}/products/tag`,
	product: (productId: Id<"products">) => `${FINANCE_PATH}/products/${productId}`,
	revenue: "/insight?tab=inntekter",
	fiken: "https://fiken.no",
} as const;
