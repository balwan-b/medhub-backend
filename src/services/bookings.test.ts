import test from "node:test";
import assert from "node:assert/strict";

import { db } from "../db/index.js";
import { pgDb } from "../db/pg.js";
import { AppError } from "../lib/http.js";
import { createBookingForSlot } from "./bookings.js";

const createQueryChain = <T>(result: T) => {
  const chain: Record<string, unknown> = {};

  for (const method of [
    "from",
    "leftJoin",
    "where",
    "orderBy",
    "limit",
    "offset",
    "groupBy",
    "for",
    "returning",
  ]) {
    chain[method] = () => chain;
  }

  chain.then = (resolve: (value: T) => unknown) => Promise.resolve(result).then(resolve);
  return chain;
};

type TxLike = {
  select: (...args: unknown[]) => unknown;
  insert: (...args: unknown[]) => unknown;
};

/**
 * Patches both the read-only `db.select` (used for pre-flight checks before
 * the transaction) and `pgDb.transaction` (the transactional Drizzle client
 * used for the atomic booking write).
 *
 * The regular `db` client uses the neon-http adapter, which does not support
 * transactions in this installed Drizzle version.
 *
 * `txSelectResults` maps sequentially to tx.select() calls made *inside* the
 * transaction callback; `txInsertResult` is returned by tx.insert().
 */
const withPatchedDataLayer = async (
  options: {
    /** Results for db.select() calls made before the transaction (slot, patient, duplicate pre-check) */
    selectResults: unknown[];
    /** Results for tx.select() calls made inside the transaction callback */
    txSelectResults: unknown[];
    /** Result for tx.insert() inside the transaction */
    txInsertResult: unknown[];
    /** If set, the first tx.select() call throws this error (for serialization retry tests) */
    txFirstSelectError?: Error & { code?: string };
    txFirstSelectErrorAttempt?: number;
  },
  run: () => Promise<void>,
) => {
  const originalSelect = (db as { select: unknown }).select;
  const originalTransaction = (pgDb as { transaction: unknown }).transaction;
  let outerSelectCall = 0;
  let txSelectCall = 0;
  let txAttempt = 0;

  (db as unknown as { select: (...args: unknown[]) => unknown }).select = () =>
    createQueryChain(options.selectResults[outerSelectCall++] ?? []);

  (pgDb as unknown as { transaction: (...args: unknown[]) => unknown }).transaction = async (
    fn: (tx: TxLike) => Promise<unknown>,
  ) => {
    txAttempt += 1;
    txSelectCall = 0; // reset per attempt

    const tx: TxLike = {
      select: () => {
        const idx = txSelectCall++;

        if (
          options.txFirstSelectError &&
          (options.txFirstSelectErrorAttempt === undefined
            ? txAttempt === 1
            : txAttempt === options.txFirstSelectErrorAttempt) &&
          idx === 0
        ) {
          return {
            from: () => ({
              where: () => ({
                for: () => {
                  return Promise.reject(options.txFirstSelectError);
                },
              }),
            }),
          };
        }

        return createQueryChain(options.txSelectResults[idx] ?? []);
      },
      insert: () => ({
        values: () => ({
          returning: () => Promise.resolve(options.txInsertResult),
        }),
      }),
    };

    return fn(tx);
  };

  try {
    await run();
  } finally {
    (db as unknown as { select: unknown }).select = originalSelect;
    (pgDb as unknown as { transaction: unknown }).transaction = originalTransaction;
  }
};

test("createBookingForSlot succeeds for an available slot", async () => {
  await withPatchedDataLayer(
    {
      // Pre-flight: findSlotById, assertPatientExists, getExistingBookingId, getBookingDetails
      selectResults: [
        [{ id: 1, status: "active", capacity: 2 }],
        [{ id: "pat_1", role: "patient" }],
        [],
        [
          {
            id: 99,
            createdAt: new Date("2026-01-01T09:00:00Z"),
            appointmentSlot: { name: "Morning OPD", status: "active", capacity: 2 },
            medicalService: { name: "Cardiology Review", code: "CARD-01" },
            department: { name: "Cardiology" },
            doctor: { name: "Dr. Singh" },
            bookingCount: 1,
          },
        ],
      ],
      // Inside transaction: slot FOR UPDATE, duplicate check, occupancy count
      txSelectResults: [
        [{ id: 1, capacity: 2, status: "active" }], // slot lock
        [],                                           // no duplicate
        [{ count: 0 }],                              // occupancy
      ],
      txInsertResult: [{ id: 99 }],
    },
    async () => {
      const result = await createBookingForSlot(1, "pat_1");

      assert.equal(result.bookingId, 99);
      assert.equal(result.booking.id, 99);
      assert.equal(result.booking.appointmentSlot?.name, "Morning OPD");
    },
  );
});

test("createBookingForSlot rejects duplicate patient-slot bookings", async () => {
  await withPatchedDataLayer(
    {
      // Pre-flight: findSlotById, assertPatientExists, getExistingBookingId returns a hit
      selectResults: [
        [{ id: 1, status: "active", capacity: 2 }],
        [{ id: "pat_1", role: "patient" }],
        [{ id: 55 }], // duplicate found pre-flight
      ],
      txSelectResults: [],
      txInsertResult: [],
    },
    async () => {
      await assert.rejects(() => createBookingForSlot(1, "pat_1"), (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "BOOKING_ALREADY_EXISTS");
        return true;
      });
    },
  );
});

test("createBookingForSlot rejects missing appointment slots", async () => {
  await withPatchedDataLayer(
    {
      selectResults: [[]],
      txSelectResults: [],
      txInsertResult: [],
    },
    async () => {
      await assert.rejects(() => createBookingForSlot(999, "pat_1"), (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "APPOINTMENT_SLOT_NOT_FOUND");
        return true;
      });
    },
  );
});

test("createBookingForSlot rejects missing patient records", async () => {
  await withPatchedDataLayer(
    {
      selectResults: [
        [{ id: 1, status: "active", capacity: 2 }],
        [{ id: "doc_1", role: "doctor" }], // wrong role — not a patient
      ],
      txSelectResults: [],
      txInsertResult: [],
    },
    async () => {
      await assert.rejects(() => createBookingForSlot(1, "pat_missing"), (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "PATIENT_NOT_FOUND");
        return true;
      });
    },
  );
});

test("createBookingForSlot retries serialization conflicts and then succeeds", async () => {
  const serializationError = Object.assign(
    new Error("could not serialize access due to concurrent update"),
    { code: "40001" },
  );

  await withPatchedDataLayer(
    {
      selectResults: [
        [{ id: 1, status: "active", capacity: 2 }],
        [{ id: "pat_1", role: "patient" }],
        [],
        [
          {
            id: 77,
            createdAt: new Date("2026-01-01T09:00:00Z"),
            appointmentSlot: { name: "Late Clinic", status: "active", capacity: 2 },
            medicalService: { name: "General Medicine", code: "GEN-01" },
            department: { name: "General Medicine" },
            doctor: { name: "Dr. Sharma" },
            bookingCount: 1,
          },
        ],
      ],
      txSelectResults: [
        [{ id: 1, capacity: 2, status: "active" }], // slot lock on attempt 2
        [],                                           // no duplicate
        [{ count: 0 }],                              // occupancy
      ],
      txInsertResult: [{ id: 77 }],
      txFirstSelectError: serializationError,
      txFirstSelectErrorAttempt: 1,
    },
    async () => {
      const result = await createBookingForSlot(1, "pat_1");
      assert.equal(result.bookingId, 77);
    },
  );
});

test("createBookingForSlot rejects slots at enforced capacity", async () => {
  await withPatchedDataLayer(
    {
      selectResults: [
        [{ id: 1, status: "active", capacity: 1 }],
        [{ id: "pat_1", role: "patient" }],
        [],
      ],
      // Inside transaction: slot lock returns capacity 1, occupancy count returns 1
      txSelectResults: [
        [{ id: 1, capacity: 1, status: "active" }], // slot lock
        [],                                           // no duplicate
        [{ count: 1 }],                              // occupancy = full
      ],
      txInsertResult: [],
    },
    async () => {
      await assert.rejects(() => createBookingForSlot(1, "pat_1"), (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "APPOINTMENT_SLOT_FULL");
        return true;
      });
    },
  );
});
