import express from "express";
import {
  auditError,
  auditInfo,
  auditWarn,
  maskPortalCode,
  maskUserId,
} from "../lib/audit.js";
import { resolveAuthorizedPatientId } from "../lib/authorization.js";
import { AppError, asAppError, buildClientErrorResponse } from "../lib/http.js";
import {
  normalizePortalCode,
  parsePositiveInt,
  validateIdentifier,
} from "../lib/validation.js";
import {
  createBookingForPortalCode,
  createBookingForSlot,
  listBookingsForActor,
} from "../services/bookings.js";

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const result = await listBookingsForActor(req);

    auditInfo(req, "BOOKINGS_LIST_READ", "booking", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
    });

    res.status(200).json(result);
  } catch (error) {
    auditError(req, "BOOKINGS_LIST_FAILED", error, "booking");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.post("/", async (req, res) => {
  try {
    const slotId = parsePositiveInt(req.body?.slotId, "slotId", { maximum: 1_000_000 });
    const requestedPatientId =
      req.body?.patientId != null
        ? validateIdentifier(req.body?.patientId, "patientId")
        : null;
    const patientId = resolveAuthorizedPatientId(req, requestedPatientId);

    auditInfo(req, "BOOKING_CREATE_REQUESTED", "booking", {
      slotId,
      patientId: maskUserId(patientId),
    });
    const { booking, bookingId } = await createBookingForSlot(slotId, patientId);

    auditInfo(req, "BOOKING_CREATED", "booking", {
      bookingId,
      slotId,
      patientId: maskUserId(patientId),
    });

    res.status(201).json({ data: booking });
  } catch (error) {
    auditError(req, "BOOKING_CREATE_FAILED", error, "booking");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.post("/join", async (req, res) => {
  try {
    const portalCode = normalizePortalCode(req.body?.portalCode);
    const requestedPatientId =
      req.body?.patientId != null
        ? validateIdentifier(req.body?.patientId, "patientId")
        : null;
    const patientId = resolveAuthorizedPatientId(req, requestedPatientId);

    auditInfo(req, "BOOKING_JOIN_REQUESTED", "booking", {
      portalCode: maskPortalCode(portalCode),
      patientId: maskUserId(patientId),
    });
    const { booking, bookingId } = await createBookingForPortalCode(
      portalCode,
      patientId,
    );

    auditInfo(req, "BOOKING_JOIN_CREATED", "booking", {
      bookingId,
      portalCode: maskPortalCode(portalCode),
      patientId: maskUserId(patientId),
    });

    res.status(201).json({ data: booking });
  } catch (error) {
    auditError(req, "BOOKING_JOIN_FAILED", error, "booking");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

export default router;
