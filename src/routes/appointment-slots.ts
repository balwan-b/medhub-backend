import express from "express";
import {
  auditInfo,
  auditWarn,
  maskPortalCode,
  maskUserId,
} from "../lib/audit.js";
import { asyncHandler } from "../lib/async-handler.js";
import {
  buildPaginatedResponse,
  buildDataResponse,
} from "../lib/api-response.js";
import { parsePositiveInt, validateIdentifier } from "../lib/validation.js";
import { resolveAuthorizedDoctorId } from "../lib/authorization.js";
import { getAppointmentSlotLifecycleNote } from "../lib/appointment-slot-status.js";
import {
  createAppointmentSlotRecord,
  getAppointmentSlotDetails,
  listAppointmentSlots,
  parseAppointmentSlotCreateInput,
} from "../services/appointment-slots.js";

const router = express.Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const result = await listAppointmentSlots(req);

    auditInfo(req, "APPOINTMENT_SLOTS_LIST_READ", "appointment_slot", {
      totalCount: result.pagination.total,
      currentPage: result.pagination.page,
      limitPerPage: result.pagination.limit,
    });

    res
      .status(200)
      .json(
        buildPaginatedResponse(
          result.data,
          result.pagination.page,
          result.pagination.limit,
          result.pagination.total,
        ),
      );
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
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

    res.status(200).json(buildDataResponse(slotDetails));
  }),
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const payload = parseAppointmentSlotCreateInput(
      req.body as Record<string, unknown>,
    );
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

    res.status(201).json(buildDataResponse(createdSlot));
  }),
);

export default router;
