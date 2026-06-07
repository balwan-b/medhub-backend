import test from "node:test";
import assert from "node:assert/strict";

import { db } from "../db/index.js";
import { pgPool } from "../db/pg.js";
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
  ]) {
    chain[method] = () => chain;
  }

  chain.then = (resolve: (value: T) => unknown) => Promise.resolve(result).then(resolve);
  return chain;
};

const withPatchedDataLayer = async (
  options: {
    selectResults: unknown[];
    queryImpl: (sqlText: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
  },
  run: () => Promise<void>,
) => {
  const originalSelect = (db as { select: unknown }).select;
  const originalConnect = pgPool.connect;
  let selectCall = 0;

  (db as unknown as { select: (...args: unknown[]) => unknown }).select = () =>
    createQueryChain(options.selectResults[selectCall++] ?? []);

  pgPool.connect = (async () =>
    ({
      query: (sqlText: string, params?: unknown[]) => options.queryImpl(sqlText, params),
      release: () => undefined,
    }) as never) as typeof pgPool.connect;

  try {
    await run();
  } finally {
    (db as unknown as { select: unknown }).select = originalSelect;
    pgPool.connect = originalConnect;
  }
};

test("createBookingForSlot succeeds for an available slot", async () => {
  await withPatchedDataLayer(
    {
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
      queryImpl: async (sqlText) => {
        const normalized = sqlText.trim().toLowerCase();

        if (normalized.startsWith("begin")) return { rows: [] };
        if (normalized.includes("from appointment_slots")) {
          return { rows: [{ id: 1, capacity: 2, status: "active" }] };
        }
        if (normalized.includes("from bookings") && normalized.includes("patient_id")) {
          return { rows: [] };
        }
        if (normalized.includes("count(*)::text")) {
          return { rows: [{ count: "0" }] };
        }
        if (normalized.startsWith("insert into bookings")) {
          return { rows: [{ id: 99 }] };
        }
        if (normalized.startsWith("commit")) return { rows: [] };

        throw new Error(`Unexpected SQL in success test: ${sqlText}`);
      },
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
      selectResults: [
        [{ id: 1, status: "active", capacity: 2 }],
        [{ id: "pat_1", role: "patient" }],
        [{ id: 55 }],
      ],
      queryImpl: async () => ({ rows: [] }),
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
      queryImpl: async () => ({ rows: [] }),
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
        [{ id: "doc_1", role: "doctor" }],
      ],
      queryImpl: async () => ({ rows: [] }),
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
  let slotReadAttempts = 0;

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
      queryImpl: async (sqlText) => {
        const normalized = sqlText.trim().toLowerCase();

        if (normalized.startsWith("begin")) return { rows: [] };
        if (normalized.includes("from appointment_slots")) {
          slotReadAttempts += 1;
          if (slotReadAttempts === 1) {
            const error = new Error("could not serialize access due to concurrent update") as Error & {
              code?: string;
            };
            error.code = "40001";
            throw error;
          }
          return { rows: [{ id: 1, capacity: 2, status: "active" }] };
        }
        if (normalized.startsWith("rollback")) return { rows: [] };
        if (normalized.includes("from bookings") && normalized.includes("patient_id")) {
          return { rows: [] };
        }
        if (normalized.includes("count(*)::text")) {
          return { rows: [{ count: "0" }] };
        }
        if (normalized.startsWith("insert into bookings")) {
          return { rows: [{ id: 77 }] };
        }
        if (normalized.startsWith("commit")) return { rows: [] };

        throw new Error(`Unexpected SQL in retry test: ${sqlText}`);
      },
    },
    async () => {
      const result = await createBookingForSlot(1, "pat_1");
      assert.equal(result.bookingId, 77);
      assert.equal(slotReadAttempts, 2);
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
      queryImpl: async (sqlText) => {
        const normalized = sqlText.trim().toLowerCase();

        if (normalized.startsWith("begin")) return { rows: [] };
        if (normalized.includes("from appointment_slots")) {
          return { rows: [{ id: 1, capacity: 1, status: "active" }] };
        }
        if (normalized.includes("from bookings") && normalized.includes("patient_id")) {
          return { rows: [] };
        }
        if (normalized.includes("count(*)::text")) {
          return { rows: [{ count: "1" }] };
        }
        if (normalized.startsWith("rollback")) return { rows: [] };

        throw new Error(`Unexpected SQL in capacity test: ${sqlText}`);
      },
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
