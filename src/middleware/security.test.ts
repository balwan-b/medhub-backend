import test from "node:test";
import assert from "node:assert/strict";
import type { Request } from "express";

import {
  classifyRoute,
  resolveSecurityContext,
  resolveWindowPolicy,
} from "./security.js";

const makeRequest = (method: string, originalUrl: string): Request =>
  ({
    method,
    originalUrl,
    baseUrl: "",
    path: originalUrl,
  }) as Request;

test("classifyRoute marks booking writes as high risk", () => {
  const routeClass = classifyRoute(makeRequest("POST", "/api/bookings"));
  assert.equal(routeClass, "high-risk-booking");
});

test("classifyRoute marks stats reads as low risk", () => {
  const routeClass = classifyRoute(makeRequest("GET", "/api/stats"));
  assert.equal(routeClass, "low-risk-stats");
});

test("resolveWindowPolicy keeps booking limits tighter than stats limits", () => {
  const bookingPolicy = resolveWindowPolicy({
    role: "patient",
    routeClass: "high-risk-booking",
    sensitivity: "clinical-scheduling",
    intent: "self-service",
    targetScope: "own",
  });
  const statsPolicy = resolveWindowPolicy({
    role: "patient",
    routeClass: "low-risk-stats",
    sensitivity: "clinical-analytics",
    intent: "self-service",
    targetScope: "assigned",
  });

  assert.ok(bookingPolicy.max < statsPolicy.max);
});

test("resolveSecurityContext captures actor intent and sensitivity", () => {
  const request = {
    method: "GET",
    originalUrl: "/api/users/123",
    baseUrl: "",
    path: "/api/users/123",
    user: {
      id: "doc_123",
      role: "doctor",
    },
  } as Request;

  const context = resolveSecurityContext(request);

  assert.equal(context.sensitivity, "clinical-identity");
  assert.equal(context.intent, "assigned-clinical-work");
});
