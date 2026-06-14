import { AppError } from "./http.js";
import { FIELD_LIMITS, TEXT_PATTERNS } from "./field-policies.js";

type TextOptions = {
  field: string;
  min?: number;
  max: number;
  pattern?: RegExp;
  uppercase?: boolean;
};

const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/g;

const collapseWhitespace = (value: string) => value.replace(/\s+/g, " ").trim();

export const sanitizeText = (
  value: unknown,
  { field, min = 1, max, pattern, uppercase = false }: TextOptions,
) => {
  if (typeof value !== "string") {
    throw new AppError(400, "VALIDATION_ERROR", `${field} must be a string.`);
  }

  const cleaned = collapseWhitespace(
    value.replace(CONTROL_CHAR_PATTERN, "").replace(/^[\s.,;:!?-]+|[\s.,;:!?-]+$/g, ""),
  );

  const normalized = uppercase ? cleaned.toUpperCase() : cleaned;

  if (normalized.length < min) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${field} must be at least ${min} characters.`,
    );
  }

  if (normalized.length > max) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${field} must be at most ${max} characters.`,
    );
  }

  if (pattern && !pattern.test(normalized)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${field} contains unsupported characters.`,
    );
  }

  return normalized;
};

export const sanitizeOptionalText = (
  value: unknown,
  options: TextOptions,
) => {
  if (value == null || value === "") return null;
  return sanitizeText(value, { ...options, min: 0 });
};

export const sanitizeSearchTerm = (value: unknown, field = "search") =>
  sanitizeText(value, {
    field,
    min: FIELD_LIMITS.search.min,
    max: FIELD_LIMITS.search.max,
    pattern: TEXT_PATTERNS.search,
  }).replace(/[%_]/g, "\\$&");

export const parsePositiveInt = (
  value: unknown,
  field: string,
  {
    minimum = 1,
    maximum,
    fallback,
  }: { minimum?: number; maximum?: number; fallback?: number } = {},
) => {
  if ((value == null || value === "") && fallback != null) return fallback;

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < minimum) {
    throw new AppError(400, "VALIDATION_ERROR", `${field} must be a valid integer.`);
  }

  if (maximum != null && parsed > maximum) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${field} must be at most ${maximum}.`,
    );
  }

  return parsed;
};

export const assertEnumValue = <T extends readonly string[]>(
  value: unknown,
  allowedValues: T,
  field: string,
) => {
  if (typeof value !== "string" || !allowedValues.includes(value)) {
    throw new AppError(400, "VALIDATION_ERROR", `${field} is invalid.`);
  }

  return value as T[number];
};

export const validateIdentifier = (value: unknown, field: string) =>
  sanitizeText(value, {
    field,
    min: FIELD_LIMITS.identifier.min,
    max: FIELD_LIMITS.identifier.max,
    pattern: TEXT_PATTERNS.identifier,
  });

export const normalizePortalCode = (value: unknown, field = "portalCode") =>
  sanitizeText(value, {
    field,
    min: FIELD_LIMITS.portalCode.min,
    max: FIELD_LIMITS.portalCode.max,
    uppercase: true,
    pattern: TEXT_PATTERNS.portalCode,
  });

export const createPortalCode = () => {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 7 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
};

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const validateCloudinaryAssetReference = (
  asset: {
    url: unknown;
    publicId: unknown;
  },
  {
    fieldPrefix = "banner",
    expectedFolder = "uploads",
    cloudName = process.env.CLOUDINARY_CLOUD_NAME,
  }: {
    fieldPrefix?: string;
    expectedFolder?: string;
    cloudName?: string;
  } = {},
) => {
  const url = sanitizeOptionalText(asset.url, {
    field: `${fieldPrefix}Url`,
    min: FIELD_LIMITS.bannerUrl.min,
    max: FIELD_LIMITS.bannerUrl.max,
    pattern: TEXT_PATTERNS.cloudinaryDeliveryUrl,
  });
  const publicId = sanitizeOptionalText(asset.publicId, {
    field: `${fieldPrefix}CldPubId`,
    min: FIELD_LIMITS.cloudinaryPublicId.min,
    max: FIELD_LIMITS.cloudinaryPublicId.max,
    pattern: TEXT_PATTERNS.cloudinaryPublicId,
  });

  if (!url && !publicId) {
    return {
      url: null,
      publicId: null,
    };
  }

  if (!url || !publicId) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Clinical media references must include both a delivery URL and Cloudinary asset ID.",
    );
  }

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(url);
  } catch {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldPrefix}Url must be a valid Cloudinary delivery URL.`,
    );
  }

  if (parsedUrl.protocol !== "https:" || parsedUrl.hostname !== "res.cloudinary.com") {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldPrefix}Url must use the approved Cloudinary delivery host.`,
    );
  }

  const pathParts = parsedUrl.pathname.split("/").filter(Boolean);
  const assetCloudName = pathParts[0];

  if (cloudName && assetCloudName !== cloudName) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldPrefix}Url does not belong to the configured Cloudinary cloud.`,
    );
  }

  if (expectedFolder && !publicId.startsWith(`${expectedFolder}/`)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldPrefix}CldPubId must be stored in the approved Cloudinary folder.`,
    );
  }

  const publicIdPattern = new RegExp(
    `/${escapeRegExp(publicId)}(?:\\.[A-Za-z0-9]+)?$`,
    "i",
  );

  if (!publicIdPattern.test(parsedUrl.pathname)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldPrefix}Url does not match the provided Cloudinary asset ID.`,
    );
  }

  return {
    url,
    publicId,
  };
};

const VALID_DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export const validateSchedules = (value: unknown) => {
  if (value == null) return [];

  if (!Array.isArray(value) || value.length > FIELD_LIMITS.scheduleEntries) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `schedules must be an array with up to ${FIELD_LIMITS.scheduleEntries} entries.`,
    );
  }

  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object") {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `schedule entry ${index + 1} is invalid.`,
      );
    }

    const schedule = entry as Record<string, unknown>;
    const day = sanitizeText(schedule.day, {
      field: `schedule day ${index + 1}`,
      min: FIELD_LIMITS.scheduleDay.min,
      max: FIELD_LIMITS.scheduleDay.max,
      pattern: TEXT_PATTERNS.dayName,
    }).toLowerCase();

    if (!VALID_DAYS.includes(day as (typeof VALID_DAYS)[number])) {
      throw new AppError(400, "VALIDATION_ERROR", `schedule day ${index + 1} is invalid.`);
    }

    const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;
    const startTime = sanitizeText(schedule.startTime, {
      field: `schedule start time ${index + 1}`,
      min: 5,
      max: 5,
      pattern: timePattern,
    });
    const endTime = sanitizeText(schedule.endTime, {
      field: `schedule end time ${index + 1}`,
      min: 5,
      max: 5,
      pattern: timePattern,
    });

    if (startTime >= endTime) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `schedule ${index + 1} end time must be after start time.`,
      );
    }

    return {
      day: day[0]!.toUpperCase() + day.slice(1),
      startTime,
      endTime,
    };
  });
};
