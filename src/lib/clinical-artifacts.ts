type EncounterStage =
  | "scheduled"
  | "arrived"
  | "in_consultation"
  | "completed"
  | "cancelled"
  | "no_show";

type BookingArtifactInput = {
  bookingId: number;
  createdAt: Date | string;
  slotName?: string | null;
  slotStatus?: "active" | "inactive" | "archived" | null;
  capacity?: number | null;
  bookingCount?: number;
  serviceName?: string | null;
  serviceCode?: string | null;
  departmentName?: string | null;
  doctorName?: string | null;
};

const serviceKeywordMap = [
  {
    keyword: /cardio|heart/i,
    carePlan: [
      "Record current vitals and cardiovascular symptoms before clinician review.",
      "Prepare baseline monitoring notes for rhythm, blood pressure, and chest discomfort history.",
      "Flag any recent ER or urgent-care escalation for same-day review.",
    ],
    prescription: ["Cardiac medication review", "Blood pressure trend follow-up"],
    multiplier: 1.35,
  },
  {
    keyword: /pediatric|child/i,
    carePlan: [
      "Confirm guardian presence and pediatric identity verification before intake.",
      "Capture growth, fever, and vaccination concerns in the intake summary.",
      "Prepare discharge guidance in caregiver-friendly language.",
    ],
    prescription: ["Pediatric dosing check", "Hydration and recovery instructions"],
    multiplier: 1.1,
  },
  {
    keyword: /ortho|bone|joint/i,
    carePlan: [
      "Document pain location, mobility limits, and injury history before consultation.",
      "Prepare imaging references or referral notes if already available.",
      "Highlight mobility-support needs for discharge planning.",
    ],
    prescription: ["Pain management review", "Mobility and rehabilitation guidance"],
    multiplier: 1.2,
  },
];

const defaultCarePlan = [
  "Complete intake verification and symptom capture before the visit begins.",
  "Prepare the service-specific assessment summary for clinician review.",
  "Confirm follow-up expectations and discharge guidance after consultation.",
];

const deriveEncounterStage = (
  status: BookingArtifactInput["slotStatus"],
): EncounterStage => {
  switch (status) {
    case "inactive":
      return "in_consultation";
    case "archived":
      return "completed";
    case "active":
    default:
      return "scheduled";
  }
};

export const buildEncounterLifecycle = (input: BookingArtifactInput) => {
  const stage = deriveEncounterStage(input.slotStatus);

  const labels: Record<EncounterStage, { label: string; note: string }> = {
    scheduled: {
      label: "SCHEDULED",
      note: "Appointment reserved and waiting for intake.",
    },
    arrived: {
      label: "ARRIVED",
      note: "Patient checked in and awaiting room assignment.",
    },
    in_consultation: {
      label: "IN CONSULTATION",
      note: "Clinical block is currently active for care delivery.",
    },
    completed: {
      label: "COMPLETED",
      note: "Care block has been closed and recorded for follow-up.",
    },
    cancelled: {
      label: "CANCELLED",
      note: "Visit was cancelled before consultation was completed.",
    },
    no_show: {
      label: "NO-SHOW",
      note: "Patient did not complete the scheduled attendance workflow.",
    },
  };

  return {
    stage,
    ...labels[stage],
  };
};

export const buildTreatmentSummary = (input: BookingArtifactInput) => {
  const matchedProfile =
    serviceKeywordMap.find((item) => item.keyword.test(input.serviceName ?? "")) ?? null;

  const carePlan = matchedProfile?.carePlan ?? defaultCarePlan;
  const prescriptionFocus =
    matchedProfile?.prescription ?? ["Clinical follow-up summary", "Care-path instructions"];

  return {
    summary:
      `${input.serviceName ?? "Clinical consultation"} under ${input.departmentName ?? "general care"} is prepared with an operational treatment outline.`,
    carePlan,
    prescriptionFocus,
    followUp:
      stageRequiresFollowUp(buildEncounterLifecycle(input).stage)
        ? "Follow-up coordination should be scheduled after clinician review."
        : "Follow-up timing will be determined after the visit begins.",
  };
};

const stageRequiresFollowUp = (stage: EncounterStage) =>
  stage === "completed" || stage === "in_consultation";

export const buildBillingStub = (input: BookingArtifactInput) => {
  const matchedProfile =
    serviceKeywordMap.find((item) => item.keyword.test(input.serviceName ?? "")) ?? null;
  const multiplier = matchedProfile?.multiplier ?? 1;

  const baseConsultation = Math.round((1200 + (input.bookingId % 7) * 150) * multiplier);
  const clinicalOperations = Math.round(baseConsultation * 0.18);
  const recordsAndCoordination = Math.round(baseConsultation * 0.1);
  const total = baseConsultation + clinicalOperations + recordsAndCoordination;

  return {
    invoiceNumber: `MH-${String(input.bookingId).padStart(5, "0")}`,
    status: "estimate" as const,
    currency: "INR",
    lineItems: [
      { label: input.serviceName ?? "Clinical consultation", amount: baseConsultation },
      { label: "Clinical operations support", amount: clinicalOperations },
      { label: "Records and coordination", amount: recordsAndCoordination },
    ],
    total,
  };
};

export const buildPatientTimeline = (input: BookingArtifactInput) => {
  const encounter = buildEncounterLifecycle(input);
  const timestamp = new Date(input.createdAt);
  const createdAt = Number.isNaN(timestamp.getTime())
    ? new Date().toISOString()
    : timestamp.toISOString();

  return [
    {
      type: "booking_created",
      title: "Appointment reserved",
      description: `${input.slotName ?? "Clinical slot"} was reserved for ${input.serviceName ?? "care delivery"}.`,
      occurredAt: createdAt,
    },
    {
      type: "encounter_stage",
      title: encounter.label,
      description: encounter.note,
      occurredAt: createdAt,
    },
    {
      type: "billing_estimate",
      title: "Billing stub prepared",
      description: "An estimated billing summary has been generated for review.",
      occurredAt: createdAt,
    },
  ];
};
