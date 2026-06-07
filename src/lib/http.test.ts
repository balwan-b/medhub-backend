import test from "node:test";
import assert from "node:assert/strict";

import {
  AppError,
  asAppError,
  buildClientErrorResponse,
  classifyDbError,
} from "./http.js";

test("buildClientErrorResponse preserves safe AppError payloads", () => {
  const response = buildClientErrorResponse(
    new AppError(409, "BOOKING_ALREADY_EXISTS", "The patient is already booked."),
  );

  assert.deepEqual(response, {
    statusCode: 409,
    body: {
      code: "BOOKING_ALREADY_EXISTS",
      message: "The patient is already booked.",
    },
  });
});

test("classifyDbError maps uniqueness issues to duplicate record responses", () => {
  const classified = classifyDbError(new Error("duplicate key value violates unique constraint"));

  assert.deepEqual(classified, {
    statusCode: 409,
    code: "DUPLICATE_RECORD",
    message: "The requested record already exists.",
  });
});

test("classifyDbError maps foreign key issues to relationship violations", () => {
  const classified = classifyDbError(new Error("insert or update violates foreign key constraint"));

  assert.deepEqual(classified, {
    statusCode: 400,
    code: "RELATIONSHIP_VIOLATION",
    message: "A referenced clinical record could not be validated.",
  });
});

test("asAppError normalizes unexpected errors into safe database errors", () => {
  const appError = asAppError(new Error("database connection dropped"));

  assert.equal(appError.statusCode, 500);
  assert.equal(appError.code, "DATABASE_ERROR");
});
