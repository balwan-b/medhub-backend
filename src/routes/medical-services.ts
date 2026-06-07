import express from "express";

import { auditError, auditInfo } from "../lib/audit.js";
import { asAppError, buildClientErrorResponse } from "../lib/http.js";
import {
  createMedicalServiceRecord,
  getMedicalServiceDetail,
  listMedicalServices,
} from "../services/medical-services.js";

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const result = await listMedicalServices(req);

    auditInfo(req, "MEDICAL_SERVICES_LIST_READ", "medical_service", {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
    });

    res.status(200).json(result);
  } catch (error) {
    auditError(req, "MEDICAL_SERVICES_LIST_FAILED", error, "medical_service");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.post("/", async (req, res) => {
  try {
    const createdService = await createMedicalServiceRecord(
      req,
      req.body as Record<string, unknown>,
    );

    auditInfo(req, "MEDICAL_SERVICE_CREATED", "medical_service", {
      medicalServiceId: createdService.id,
      code: createdService.code,
    });

    res.status(201).json({ data: createdService });
  } catch (error) {
    auditError(req, "MEDICAL_SERVICE_CREATE_FAILED", error, "medical_service");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.get("/:id", async (req, res) => {
  try {
    const result = await getMedicalServiceDetail(req, req.params.id);

    auditInfo(req, "MEDICAL_SERVICE_READ", "medical_service", {
      medicalServiceId: result.data.id,
      code: result.data.code,
    });

    res.status(200).json(result);
  } catch (error) {
    auditError(req, "MEDICAL_SERVICE_READ_FAILED", error, "medical_service");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

export default router;
