import { z } from "zod";

export const roles = [
  "owner",
  "admin",
  "analyst",
  "reviewer",
  "viewer",
] as const;
export type OrganizationRole = (typeof roles)[number];
export interface Identity {
  subject: string;
}
export interface TenantContext extends Identity {
  organizationId: string;
  role: OrganizationRole;
}
export const applicationSchema = z
  .object({
    borrowerName: z.string().trim().min(1).max(200),
    borrowerType: z.enum([
      "individual",
      "sole_proprietor",
      "partnership",
      "company",
    ]),
    productCode: z.string().trim().min(1).max(100),
    requestedAmountPaise: z.string().regex(/^[1-9]\d{0,14}$/),
    termMonths: z.number().int().min(1).max(600),
    purpose: z.string().trim().min(1).max(2000),
    currency: z.literal("INR"),
  })
  .strict();
export type NewApplication = z.infer<typeof applicationSchema>;
export interface LoanApplication extends NewApplication {
  id: string;
  organizationId: string;
  status: string;
  createdBy: string;
  createdAt: string;
}
export const underwritingAgents = [
  { id: "cash_flow", name: "Cash Flow Analysis" },
  { id: "credit_history", name: "Credit History Analysis" },
  { id: "debt_capacity", name: "Debt and Repayment Capacity" },
  { id: "policy_compliance", name: "Policy Compliance" },
] as const;
