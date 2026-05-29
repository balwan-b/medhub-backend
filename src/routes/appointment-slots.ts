import express from "express";
import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";

import { db } from "../db/index.js";
import {
  appointmentSlots,
  departments,
  medicalServices,
} from "../db/schema/app.js";
import { user } from "../db/schema/auth.js";

const router = express.Router();

// Get all appointment slots with optional search, filtering and pagination
router.get("/", async (req, res) => {
  try {
    const { search, service, doctor, page = 1, limit = 10 } = req.query;

    const currentPage = Math.max(1, parseInt(String(page), 10) || 1);
    const limitPerPage = Math.min(
      Math.max(1, parseInt(String(limit), 10) || 10),
      100,
    ); // Max 100 records per page

    const offset = (currentPage - 1) * limitPerPage;

    const filterConditions = [];

    // Filter by slot name OR clinical portal access code
    if (search) {
      filterConditions.push(
        or(
          ilike(appointmentSlots.name, `%${search}%`),
          ilike(appointmentSlots.portalCode, `%${search}%`),
        ),
      );
    }

    // Match against medical service items
    if (service) {
      const servicePattern = `%${String(service).replace(/[%_]/g, "\\$&")}%`;
      filterConditions.push(ilike(medicalServices.name, servicePattern));
    }

    // Match against doctor names
    if (doctor) {
      const doctorPattern = `%${String(doctor).replace(/[%_]/g, "\\$&")}%`;
      filterConditions.push(ilike(user.name, doctorPattern));
    }

    const whereClause =
      filterConditions.length > 0 ? and(...filterConditions) : undefined;

    const countResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(appointmentSlots)
      .leftJoin(
        medicalServices,
        eq(appointmentSlots.serviceId, medicalServices.id),
      )
      .leftJoin(user, eq(appointmentSlots.doctorId, user.id))
      .where(whereClause);

    const totalCount = countResult[0]?.count ?? 0;

    const slotsList = await db
      .select({
        ...getTableColumns(appointmentSlots),
        medicalService: { ...getTableColumns(medicalServices) },
        doctor: { ...getTableColumns(user) },
      })
      .from(appointmentSlots)
      .leftJoin(
        medicalServices,
        eq(appointmentSlots.serviceId, medicalServices.id),
      )
      .leftJoin(user, eq(appointmentSlots.doctorId, user.id))
      .where(whereClause)
      .orderBy(desc(appointmentSlots.createdAt))
      .limit(limitPerPage)
      .offset(offset);

    res.status(200).json({
      data: slotsList,
      pagination: {
        page: currentPage,
        limit: limitPerPage,
        total: totalCount,
        totalPages: Math.ceil(totalCount / limitPerPage),
      },
    });
  } catch (e) {
    console.error(`GET /appointment-slots error: ${e}`);
    res.status(500).json({ error: "Failed to get appointment slots" });
  }
});

// Get appointment slot details with assigned doctor, service, and clinical department
router.get("/:id", async (req, res) => {
  const slotId = Number(req.params.id);

  if (!Number.isFinite(slotId))
    return res.status(400).json({ error: "No Appointment Slot found." });

  const [slotDetails] = await db
    .select({
      ...getTableColumns(appointmentSlots),
      medicalService: {
        ...getTableColumns(medicalServices),
      },
      department: {
        ...getTableColumns(departments),
      },
      doctor: {
        ...getTableColumns(user),
      },
    })
    .from(appointmentSlots)
    .leftJoin(
      medicalServices,
      eq(appointmentSlots.serviceId, medicalServices.id),
    )
    .leftJoin(user, eq(appointmentSlots.doctorId, user.id))
    .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
    .where(eq(appointmentSlots.id, slotId));

  if (!slotDetails)
    return res.status(404).json({ error: "No Appointment Slot found." });

  res.status(200).json({ data: slotDetails });
});

router.post("/", async (req, res) => {
  try {
    const [createdSlot] = await db
      .insert(appointmentSlots)
      .values({
        ...req.body,
        portalCode: Math.random().toString(36).substring(2, 9),
        schedules: [],
      })
      .returning({ id: appointmentSlots.id });

    if (!createdSlot) throw new Error("Insertion failed");

    res.status(201).json({ data: createdSlot });
  } catch (e) {
    console.error(`POST /appointment-slots error ${e}`);
    res.status(500).json({ error: "Failed to create appointment slot" });
  }
});

export default router;
