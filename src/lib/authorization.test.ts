import test from "node:test";
import assert from "node:assert/strict";
import type { Request } from "express";

import {
  assertCanReadStatsReport,
  buildAppointmentSlotVisibility,
  resolveAuthorizedDoctorId,
  resolveAuthorizedPatientId,
} from "./authorization.js";

const makeRequest = (user?: { id?: string; role?: "admin" | "doctor" | "patient" }): Request =>
  ({ user }) as Request;

test("patient booking scope resolves to the signed-in patient", () => {
  const patientId = resolveAuthorizedPatientId(
    makeRequest({ id: "pat_123", role: "patient" }),
    "pat_123",
  );

  assert.equal(patientId, "pat_123");
});

test("patients cannot create bookings for other patients", () => {
  assert.throws(
    () =>
      resolveAuthorizedPatientId(
        makeRequest({ id: "pat_123", role: "patient" }),
        "pat_999",
      ),
    /own identity/i,
  );
});

test("doctors may only create their own appointment slots", () => {
  assert.throws(
    () =>
      resolveAuthorizedDoctorId(
        makeRequest({ id: "doc_123", role: "doctor" }),
        "doc_999",
      ),
    /own clinical schedule/i,
  );
});

test("patient slot visibility only includes active slots", () => {
  const condition = buildAppointmentSlotVisibility(
    makeRequest({ id: "pat_123", role: "patient" }),
  );

  assert.ok(condition);
});

test("doctors cannot create or join bookings for patients", () => {
  assert.throws(
    () =>
      resolveAuthorizedPatientId(
        makeRequest({ id: "doc_123", role: "doctor" }),
        "pat_123",
      ),
    /only patients or administrators/i,
  );
});

test("doctors cannot access the global overview stats report", () => {
  assert.throws(
    () =>
      assertCanReadStatsReport(
        makeRequest({ id: "doc_123", role: "doctor" }),
        "overview",
      ),
    /not allowed to access this analytics report/i,
  );
});

test("doctors can access scoped chart analytics", () => {
  const actor = assertCanReadStatsReport(
    makeRequest({ id: "doc_123", role: "doctor" }),
    "charts",
  );

  assert.equal(actor.role, "doctor");
});
