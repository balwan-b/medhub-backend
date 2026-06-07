import test from "node:test";
import assert from "node:assert/strict";
import type { Request } from "express";

import { db } from "../db/index.js";
import { AppError } from "../lib/http.js";
import { createMedicalServiceRecord } from "./medical-services.js";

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

const makeAdminRequest = (): Request =>
  ({
    user: {
      id: "admin_1",
      role: "admin",
    },
  }) as Request;

test("createMedicalServiceRecord rejects unknown departments", async () => {
  await withPatchedDb(
    {
      selectResults: [[]],
    },
    async () => {
      await assert.rejects(
        () =>
          createMedicalServiceRecord(makeAdminRequest(), {
            departmentId: 42,
            code: "CARD-01",
            name: "Cardiology Review",
            description: "Follow-up cardiology assessment",
          }),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.code, "DEPARTMENT_NOT_FOUND");
          return true;
        },
      );
    },
  );
});

test("createMedicalServiceRecord validates service payloads before insert", async () => {
  await withPatchedDb(
    {
      selectResults: [[{ id: 5 }]],
      insertResult: [{ id: 18, code: "CARD-01" }],
    },
    async () => {
      const result = await createMedicalServiceRecord(makeAdminRequest(), {
        departmentId: 5,
        code: " card-01 ",
        name: "  Cardiology Review Clinic ",
        description: " Follow-up cardiology assessment ",
      });

      assert.equal(result.id, 18);
      assert.equal(result.code, "CARD-01");
    },
  );
});
