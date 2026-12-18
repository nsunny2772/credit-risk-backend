import type { AssessmentInputs } from "@src/types/legacy/assessment.types";
import { DEMO_POLICY_ID } from "@services/policy-engine";

export const inputs = (days = 96): AssessmentInputs => ({
  assessmentDate: "2026-09-04",
  borrower: {
    id: "B-2084",
    name: "Synthetic",
    synthetic: true,
    assessmentDate: "2026-09-04",
  },
  evidence: {
    accounts: [],
    statements: [],
    transactions: [],
    transfers: [],
    loans: [
      {
        id: "L-1",
        product: "business_term_loan",
        principalPaise: "60000000",
        openedOn: "2025-05-31",
        scope: {
          lenderType: "commercial_bank",
          agricultural: false,
          restructured: false,
          governmentGuaranteed: false,
        },
      },
    ],
    instalments: [
      {
        id: "I-1",
        loanId: "L-1",
        dueOn: new Date(Date.UTC(2026, 8, 4) - days * 86400000)
          .toISOString()
          .slice(0, 10),
        principalPaise: "2000000",
        interestPaise: "400000",
        sourceRef: "synthetic:schedule/I-1",
      },
    ],
    repayments: [],
  },
  policy: {
    id: DEMO_POLICY_ID,
    issuer: "RBI",
    title: "Commercial-bank IRAC",
    version: "2026-07-01",
    sourceUrl:
      "https://www.rbi.org.in/SCRIPTS/NotificationPreVersion.aspx?Histid=274&id=13146",
    retrievedOn: "2026-11-29",
    effectiveFrom: "2026-07-01",
    assessmentDate: "2026-09-04",
    clauseRef: "42(1)",
    passage:
      "interest and / or instalment of principal remains overdue for a period of more than 90 days in respect of a term loan",
    scope: "Ordinary commercial-bank term loans",
    configurationStatus: "source_verified",
    contentSha256:
      "8991d4a8df2e026e71c48adde24cc1826caebe7a9c1d19e6570c7d0d06ca1a41",
  },
});
