export const CLINICAL_VALIDATION_CONTRACT_VERSION = "2026-06-01";

export const TEXT_PATTERNS = {
  identifier: /^[A-Za-z0-9:_-]+$/,
  search: /^[A-Za-z0-9\s\-&(),./]+$/,
  personName: /^[A-Za-z\s.'-]+$/,
  departmentName: /^[A-Za-z0-9\s\-&()/.]+$/,
  serviceName: /^[A-Za-z0-9\s\-(),/&.]+$/,
  descriptiveText: /^[A-Za-z0-9\s\-(),/&.%:;]+$/,
  uppercaseCode: /^[A-Z0-9-]+$/,
  portalCode: /^[A-HJ-NP-Z2-9]+$/,
  cloudinaryPublicId: /^[A-Za-z0-9/_-]+$/,
  cloudinaryDeliveryUrl: /^https:\/\/res\.cloudinary\.com\/.+/i,
  url: /^https?:\/\/.+/i,
  dayName: /^[A-Za-z]+$/,
} as const;

export const FIELD_LIMITS = {
  identifier: { min: 3, max: 128 },
  portalCode: { min: 6, max: 12 },
  name: { min: 2, max: 80 },
  longName: { min: 3, max: 100 },
  description: { min: 5, max: 500 },
  department: { min: 2, max: 80 },
  code: { min: 3, max: 24 },
  search: { min: 1, max: 64 },
  bannerUrl: { min: 10, max: 2048 },
  cloudinaryPublicId: { min: 3, max: 255 },
  scheduleDay: { min: 3, max: 10 },
  slotCapacity: { min: 1, max: 500 },
  scheduleEntries: 14,
} as const;
