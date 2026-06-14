import test from "node:test";
import assert from "node:assert/strict";

import {
  sanitizeSearchTerm,
  normalizePortalCode,
  parsePositiveInt,
  sanitizeText,
  validateCloudinaryAssetReference,
  validateSchedules,
} from "./validation.js";

test("sanitizeText trims and normalizes input", () => {
  const value = sanitizeText("  Cardiology   Department  ", {
    field: "name",
    max: 64,
    pattern: /^[A-Za-z\s]+$/,
  });

  assert.equal(value, "Cardiology Department");
});

test("sanitizeText strips punctuation noise around values", () => {
  const value = sanitizeText("...Orthopedics Clinic!!!", {
    field: "name",
    max: 64,
    pattern: /^[A-Za-z\s]+$/,
  });

  assert.equal(value, "Orthopedics Clinic");
});

test("parsePositiveInt enforces maximum values", () => {
  assert.throws(
    () => parsePositiveInt("150", "limit", { maximum: 100 }),
    /at most 100/i,
  );
});

test("normalizePortalCode uppercases and validates clinical codes", () => {
  assert.equal(normalizePortalCode("ab4c6d7"), "AB4C6D7");
  assert.throws(() => normalizePortalCode("abc1o0"), /unsupported|invalid/i);
});

test("validateSchedules rejects reversed time ranges", () => {
  assert.throws(
    () =>
      validateSchedules([
        {
          day: "Monday",
          startTime: "13:00",
          endTime: "09:00",
        },
      ]),
    /end time must be after start time/i,
  );
});

test("sanitizeSearchTerm rejects unsupported wildcard characters", () => {
  assert.throws(() => sanitizeSearchTerm("cardio_%"), /unsupported characters/i);
});

test("validateSchedules accepts normalized clinical availability entries", () => {
  const schedules = validateSchedules([
    {
      day: "monday",
      startTime: "09:00",
      endTime: "13:00",
    },
  ]);

  assert.deepEqual(schedules, [
    {
      day: "Monday",
      startTime: "09:00",
      endTime: "13:00",
    },
  ]);
});

test("validateCloudinaryAssetReference accepts matching Cloudinary assets", () => {
  const asset = validateCloudinaryAssetReference(
    {
      url: "https://res.cloudinary.com/demo/image/upload/v1/uploads/clinic-banner.webp",
      publicId: "uploads/clinic-banner",
    },
    {
      cloudName: "demo",
    },
  );

  assert.deepEqual(asset, {
    url: "https://res.cloudinary.com/demo/image/upload/v1/uploads/clinic-banner.webp",
    publicId: "uploads/clinic-banner",
  });
});

test("validateCloudinaryAssetReference rejects mismatched public ids", () => {
  assert.throws(
    () =>
      validateCloudinaryAssetReference(
        {
          url: "https://res.cloudinary.com/demo/image/upload/v1/uploads/clinic-banner.webp",
          publicId: "uploads/other-banner",
        },
        {
          cloudName: "demo",
        },
      ),
    /does not match/i,
  );
});
