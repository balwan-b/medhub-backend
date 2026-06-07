import express from "express";
import { auditError, auditInfo, auditWarn, maskPortalCode, maskUserId } from "../lib/audit.js";
import { AppError, asAppError, buildClientErrorResponse } from "../lib/http.js";
import {
  parsePositiveInt,
  validateIdentifier,
} from "../lib/validation.js";
import { resolveAuthorizedDoctorId } from "../lib/authorization.js";
import { getAppointmentSlotLifecycleNote } from "../lib/appointment-slot-status.js";
import {
  createAppointmentSlotRecord,
  getAppointmentSlotDetails,
  listAppointmentSlots,
  parseAppointmentSlotCreateInput,
} from "../services/appointment-slots.js";

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const result = await listAppointmentSlots(req);

    auditInfo(req, "APPOINTMENT_SLOTS_LIST_READ", "appointment_slot", {
      totalCount: result.meta.totalCount,
      currentPage: result.meta.currentPage,
      limitPerPage: result.meta.limitPerPage,
    });

    res.status(200).json(result);
  } catch (error) {
    auditError(req, "APPOINTMENT_SLOTS_LIST_FAILED", error, "appointment_slot");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.get("/:id", async (req, res) => {
  try {
    const slotId = parsePositiveInt(req.params.id, "appointment slot id", {
      maximum: 1_000_000,
    });
    const slotDetails = await getAppointmentSlotDetails(req, slotId);

    auditInfo(req, "APPOINTMENT_SLOT_READ", "appointment_slot", {
      slotId,
      portalCode: maskPortalCode(slotDetails.portalCode),
      doctorId: maskUserId(slotDetails.doctor?.id),
      lifecycle: getAppointmentSlotLifecycleNote(slotDetails.status),
    });

    res.status(200).json({ data: slotDetails });
  } catch (error) {
    auditError(req, "APPOINTMENT_SLOT_READ_FAILED", error, "appointment_slot");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.post("/", async (req, res) => {
  try {
    const payload = parseAppointmentSlotCreateInput(req.body as Record<string, unknown>);
    const doctorId = resolveAuthorizedDoctorId(
      req,
      validateIdentifier(req.body?.doctorId, "doctorId"),
    );
    const createdSlot = await createAppointmentSlotRecord({
      ...payload,
      doctorId,
    });

    auditInfo(req, "APPOINTMENT_SLOT_CREATED", "appointment_slot", {
      slotId: createdSlot.id,
      serviceId: payload.serviceId,
      doctorId: maskUserId(doctorId),
      portalCode: maskPortalCode(createdSlot.portalCode),
      capacity: payload.capacity,
      status: payload.status,
      lifecycle: getAppointmentSlotLifecycleNote(payload.status),
    });

    res.status(201).json({ data: createdSlot });
  } catch (error) {
    auditError(req, "APPOINTMENT_SLOT_CREATE_FAILED", error, "appointment_slot");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

export default router;
