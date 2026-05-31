import express from "express";
import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";

import { db } from "../db/index.js";
import {
  appointmentSlots,
  bookings,
  departments,
  medicalServices,
} from "../db/schema/index.js";
import { user } from "../db/schema/auth.js";

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const { search, page = 1, limit = 10 } = req.query;

    const currentPage = Math.max(1, Number(page) || 1);
    const limitPerPage = Math.min(Math.max(1, Number(limit) || 10), 100);
    const offset = (currentPage - 1) * limitPerPage;

    const filters = [];

    if (search) {
      filters.push(
        or(
          ilike(departments.name, `%${String(search)}%`),
          ilike(departments.code, `%${String(search)}%`),
        ),
      );
    }

    const whereClause = filters.length ? and(...filters) : undefined;

    const countResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(departments)
      .where(whereClause);

    const totalCount = countResult[0]?.count ?? 0;

    const departmentList = await db
      .select({
        ...getTableColumns(departments),
        totalMedicalServices: sql<number>`count(${medicalServices.id})`,
      })
      .from(departments)
      .leftJoin(medicalServices, eq(medicalServices.departmentId, departments.id))
      .where(whereClause)
      .groupBy(departments.id)
      .orderBy(desc(departments.createdAt))
      .limit(limitPerPage)
      .offset(offset);

    res.status(200).json({
      data: departmentList,
      pagination: {
        page: currentPage,
        limit: limitPerPage,
        total: totalCount,
        totalPages: Math.ceil(totalCount / limitPerPage),
      },
    });
  } catch (error) {
    console.error("GET /departments error:", error);
    res.status(500).json({ message: "Failed to fetch departments" });
  }
});

router.post("/", async (req, res) => {
  try {
    const { code, name, description } = req.body;

    if (!code || !name) {
      return res.status(400).json({ message: "code and name are required" });
    }

    const [createdDepartment] = await db
      .insert(departments)
      .values({ code, name, description })
      .returning({ id: departments.id });

    res.status(201).json({ data: createdDepartment });
  } catch (error) {
    console.error("POST /departments error:", error);
    res.status(500).json({ message: "Failed to create department" });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const departmentId = Number(req.params.id);

    if (!Number.isFinite(departmentId)) {
      return res.status(400).json({ message: "Invalid department id" });
    }

    const [department] = await db
      .select()
      .from(departments)
      .where(eq(departments.id, departmentId));

    if (!department) {
      return res.status(404).json({ message: "Department not found" });
    }

    const [servicesCount, slotsCount, doctorsCount, patientsCount] =
      await Promise.all([
        db
          .select({ count: sql<number>`count(*)` })
          .from(medicalServices)
          .where(eq(medicalServices.departmentId, departmentId)),
        db
          .select({ count: sql<number>`count(${appointmentSlots.id})` })
          .from(appointmentSlots)
          .leftJoin(
            medicalServices,
            eq(appointmentSlots.serviceId, medicalServices.id),
          )
          .where(eq(medicalServices.departmentId, departmentId)),
        db
          .select({ count: sql<number>`count(distinct ${user.id})` })
          .from(user)
          .leftJoin(appointmentSlots, eq(user.id, appointmentSlots.doctorId))
          .leftJoin(
            medicalServices,
            eq(appointmentSlots.serviceId, medicalServices.id),
          )
          .where(
            and(eq(user.role, "doctor"), eq(medicalServices.departmentId, departmentId)),
          ),
        db
          .select({ count: sql<number>`count(distinct ${user.id})` })
          .from(user)
          .leftJoin(bookings, eq(user.id, bookings.patientId))
          .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
          .leftJoin(
            medicalServices,
            eq(appointmentSlots.serviceId, medicalServices.id),
          )
          .where(
            and(eq(user.role, "patient"), eq(medicalServices.departmentId, departmentId)),
          ),
      ]);

    res.status(200).json({
      data: {
        department,
        totals: {
          medicalServices: servicesCount[0]?.count ?? 0,
          appointmentSlots: slotsCount[0]?.count ?? 0,
          doctors: doctorsCount[0]?.count ?? 0,
          patients: patientsCount[0]?.count ?? 0,
        },
      },
    });
  } catch (error) {
    console.error("GET /departments/:id error:", error);
    res.status(500).json({ message: "Failed to fetch department details" });
  }
});

router.get("/:id/medical-services", async (req, res) => {
  try {
    const departmentId = Number(req.params.id);
    const { page = 1, limit = 10 } = req.query;

    if (!Number.isFinite(departmentId)) {
      return res.status(400).json({ message: "Invalid department id" });
    }

    const currentPage = Math.max(1, Number(page) || 1);
    const limitPerPage = Math.min(Math.max(1, Number(limit) || 10), 100);
    const offset = (currentPage - 1) * limitPerPage;

    const countResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(medicalServices)
      .where(eq(medicalServices.departmentId, departmentId));

    const totalCount = countResult[0]?.count ?? 0;

    const services = await db
      .select({ ...getTableColumns(medicalServices) })
      .from(medicalServices)
      .where(eq(medicalServices.departmentId, departmentId))
      .orderBy(desc(medicalServices.createdAt))
      .limit(limitPerPage)
      .offset(offset);

    res.status(200).json({
      data: services,
      pagination: {
        page: currentPage,
        limit: limitPerPage,
        total: totalCount,
        totalPages: Math.ceil(totalCount / limitPerPage),
      },
    });
  } catch (error) {
    console.error("GET /departments/:id/medical-services error:", error);
    res.status(500).json({ message: "Failed to fetch department services" });
  }
});

router.get("/:id/appointment-slots", async (req, res) => {
  try {
    const departmentId = Number(req.params.id);
    const { page = 1, limit = 10 } = req.query;

    if (!Number.isFinite(departmentId)) {
      return res.status(400).json({ message: "Invalid department id" });
    }

    const currentPage = Math.max(1, Number(page) || 1);
    const limitPerPage = Math.min(Math.max(1, Number(limit) || 10), 100);
    const offset = (currentPage - 1) * limitPerPage;

    const countResult = await db
      .select({ count: sql<number>`count(${appointmentSlots.id})` })
      .from(appointmentSlots)
      .leftJoin(
        medicalServices,
        eq(appointmentSlots.serviceId, medicalServices.id),
      )
      .where(eq(medicalServices.departmentId, departmentId));

    const totalCount = countResult[0]?.count ?? 0;

    const slots = await db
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
      .where(eq(medicalServices.departmentId, departmentId))
      .orderBy(desc(appointmentSlots.createdAt))
      .limit(limitPerPage)
      .offset(offset);

    res.status(200).json({
      data: slots,
      pagination: {
        page: currentPage,
        limit: limitPerPage,
        total: totalCount,
        totalPages: Math.ceil(totalCount / limitPerPage),
      },
    });
  } catch (error) {
    console.error("GET /departments/:id/appointment-slots error:", error);
    res.status(500).json({ message: "Failed to fetch department slots" });
  }
});

router.get("/:id/users", async (req, res) => {
  try {
    const departmentId = Number(req.params.id);
    const { role, page = 1, limit = 10 } = req.query;

    if (!Number.isFinite(departmentId)) {
      return res.status(400).json({ message: "Invalid department id" });
    }

    if (role !== "doctor" && role !== "patient") {
      return res.status(400).json({ message: "Invalid role" });
    }

    const currentPage = Math.max(1, Number(page) || 1);
    const limitPerPage = Math.min(Math.max(1, Number(limit) || 10), 100);
    const offset = (currentPage - 1) * limitPerPage;

    const countResult =
      role === "doctor"
        ? await db
            .select({ count: sql<number>`count(distinct ${user.id})` })
            .from(user)
            .leftJoin(appointmentSlots, eq(user.id, appointmentSlots.doctorId))
            .leftJoin(
              medicalServices,
              eq(appointmentSlots.serviceId, medicalServices.id),
            )
            .where(
              and(eq(user.role, role), eq(medicalServices.departmentId, departmentId)),
            )
        : await db
            .select({ count: sql<number>`count(distinct ${user.id})` })
            .from(user)
            .leftJoin(bookings, eq(user.id, bookings.patientId))
            .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
            .leftJoin(
              medicalServices,
              eq(appointmentSlots.serviceId, medicalServices.id),
            )
            .where(
              and(eq(user.role, role), eq(medicalServices.departmentId, departmentId)),
            );

    const totalCount = countResult[0]?.count ?? 0;

    const usersList =
      role === "doctor"
        ? await db
            .select({ ...getTableColumns(user) })
            .from(user)
            .leftJoin(appointmentSlots, eq(user.id, appointmentSlots.doctorId))
            .leftJoin(
              medicalServices,
              eq(appointmentSlots.serviceId, medicalServices.id),
            )
            .where(
              and(eq(user.role, role), eq(medicalServices.departmentId, departmentId)),
            )
            .groupBy(
              user.id,
              user.name,
              user.email,
              user.emailVerified,
              user.image,
              user.role,
              user.imageCldPubId,
              user.createdAt,
              user.updatedAt,
            )
            .orderBy(desc(user.createdAt))
            .limit(limitPerPage)
            .offset(offset)
        : await db
            .select({ ...getTableColumns(user) })
            .from(user)
            .leftJoin(bookings, eq(user.id, bookings.patientId))
            .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
            .leftJoin(
              medicalServices,
              eq(appointmentSlots.serviceId, medicalServices.id),
            )
            .where(
              and(eq(user.role, role), eq(medicalServices.departmentId, departmentId)),
            )
            .groupBy(
              user.id,
              user.name,
              user.email,
              user.emailVerified,
              user.image,
              user.role,
              user.imageCldPubId,
              user.createdAt,
              user.updatedAt,
            )
            .orderBy(desc(user.createdAt))
            .limit(limitPerPage)
            .offset(offset);

    res.status(200).json({
      data: usersList,
      pagination: {
        page: currentPage,
        limit: limitPerPage,
        total: totalCount,
        totalPages: Math.ceil(totalCount / limitPerPage),
      },
    });
  } catch (error) {
    console.error("GET /departments/:id/users error:", error);
    res.status(500).json({ message: "Failed to fetch department users" });
  }
});

export default router;
