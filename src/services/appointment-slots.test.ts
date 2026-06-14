import test from "node:test";
import assert from "node:assert/strict";

import { db } from "../db/index.js";
import { AppError } from "../lib/http.js";
import {
  createAppointmentSlotRecord,
  parseAppointmentSlotCreateInput,
} from "./appointment-slots.js";

const createQueryChain = <T>(result: T) => {
  const chain: Record<string, unknown> = {};

  for (const method of ["from", "leftJoin", "where", "orderBy", "limit", "offset"]) {
    chain[method] = () => chain;
  }

  chain.then = (resolve: (value: T) => unknown) => Promise.resolve(result).then(resolve);
  return chain;
};

const withPatchedDb = async (
  options: {
    selectResults: unknown[];
    insertResult?: unknown[];
  },
  run: () => Promise<void>,
) => {
  const originalSelect = (db as { select: unknown }).select;
  const originalInsert = (db as { insert: unknown }).insert;
  let selectCall = 0;

  (db as unknown as { select: (...args: unknown[]) => unknown }).select = () =>
    createQueryChain(options.selectResults[selectCall++] ?? []);
  (db as unknown as { insert: (...args: unknown[]) => unknown }).insert = () => ({
    values: () => ({
      returning: async () => options.insertResult ?? [],
    }),
  });

  try {
    await run();
  } finally {
    (db as unknown as { select: unknown }).select = originalSelect;
    (db as unknown as { insert: unknown }).insert = originalInsert;
  }
};

test("parseAppointmentSlotCreateInput normalizes valid appointment slot payloads", () => {
  const payload = parseAppointmentSlotCreateInput({
    serviceId: 4,
    name: "  Morning Cardiology OPD  ",
    description: "  Review clinic for follow-up patients. ",
    capacity: 12,
    status: "active",
    bannerUrl: "https://res.cloudinary.com/demo/image/upload/v1/uploads/banner-1.jpg",
    bannerCldPubId: "uploads/banner-1",
    schedules: [{ day: "monday", startTime: "09:00", endTime: "12:00" }],
  });

  assert.equal(payload.name, "Morning Cardiology OPD");
  assert.equal(payload.capacity, 12);
  assert.deepEqual(payload.schedules, [
    { day: "Monday", startTime: "09:00", endTime: "12:00" },
  ]);
});

test("createAppointmentSlotRecord rejects unknown medical services", async () => {
  await withPatchedDb(
    {
      selectResults: [[], [{ id: "doc_1", role: "doctor" }]],
    },
    async () => {
      await assert.rejects(
        () =>
          createAppointmentSlotRecord({
            serviceId: 4,
            doctorId: "doc_1",
            name: "Morning Clinic",
            description: "Clinical review block",
            capacity: 12,
            status: "active",
            bannerUrl: "https://res.cloudinary.com/demo/image/upload/v1/uploads/banner-1.jpg",
            bannerCldPubId: "uploads/banner-1",
            schedules: [],
          }),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.code, "MEDICAL_SERVICE_NOT_FOUND");
          return true;
        },
      );
    },
  );
});

test("createAppointmentSlotRecord rejects invalid doctor assignments", async () => {
  await withPatchedDb(
    {
      selectResults: [[{ id: 4 }], [{ id: "pat_1", role: "patient" }]],
    },
    async () => {
      await assert.rejects(
        () =>
          createAppointmentSlotRecord({
            serviceId: 4,
            doctorId: "pat_1",
            name: "Morning Clinic",
            description: "Clinical review block",
            capacity: 12,
            status: "active",
            bannerUrl: "https://res.cloudinary.com/demo/image/upload/v1/uploads/banner-1.jpg",
            bannerCldPubId: "uploads/banner-1",
            schedules: [],
          }),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.code, "DOCTOR_NOT_FOUND");
          return true;
        },
      );
    },
  );
});
