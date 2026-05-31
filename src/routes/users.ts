import express from "express";
import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
  appointmentSlots,
  bookings,
  departments,
  medicalServices,
  roleEnum,
  user,
} from "../db/schema";

const router = express.Router();

// Get all users with optional search, filtering, and pagination
router.get("/", async (req, res) => {
  try {
    const { search, role, page = 1, limit = 10 } = req.query;

    const currentPage = Math.max(1, parseInt(String(page), 10) || 1);
    const limitPerPage = Math.min(
      Math.max(1, parseInt(String(limit), 10) || 10),
      100,
    ); // Limit to 100 max to prevent abuse

    const offset = (currentPage - 1) * limitPerPage;

    const filterConditions = [];

    // If search query exists, filter by user name OR email
    if (search) {
      filterConditions.push(
        or(ilike(user.name, `%${search}%`), ilike(user.email, `%${search}%`)),
      );
    }

    // If role filter exists, match an allowed auth enum role exactly
    if (
      role &&
      roleEnum.enumValues.includes(
        String(role) as (typeof roleEnum.enumValues)[number],
      )
    ) {
      filterConditions.push(
        eq(user.role, String(role) as (typeof roleEnum.enumValues)[number]),
      );
    }

    // Combine all filters using AND if any exist
    const whereClause =
      filterConditions.length > 0 ? and(...filterConditions) : undefined;

    // Count total matching users for accurate pagination controls
    const countResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(user)
      .where(whereClause);

    const totalCount = countResult[0]?.count ?? 0;

    // Fetch paginated users ordered by newest first
    const usersList = await db
      .select({
        ...getTableColumns(user),
      })
      .from(user)
      .where(whereClause)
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
  } catch (e) {
    console.error(`GET /users error: ${e}`);
    res.status(500).json({ error: "Failed to retrieve users" });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const userId = req.params.id;

    const [userRecord] = await db.select().from(user).where(eq(user.id, userId));

    if (!userRecord) {
      return res.status(404).json({ message: "User not found" });
    }

    res.status(200).json({ data: userRecord });
  } catch (error) {
    console.error("GET /users/:id error:", error);
    res.status(500).json({ message: "Failed to fetch user" });
  }
});

router.get("/:id/departments", async (req, res) => {
  try {
    const userId = req.params.id;
    const { page = 1, limit = 10 } = req.query;

    const [userRecord] = await db
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.id, userId));

    if (!userRecord) {
      return res.status(404).json({ message: "User not found" });
    }

    if (userRecord.role !== "doctor" && userRecord.role !== "patient") {
      return res.status(200).json({
        data: [],
        pagination: { page: 1, limit: 0, total: 0, totalPages: 0 },
      });
    }

    const currentPage = Math.max(1, Number(page) || 1);
    const limitPerPage = Math.min(Math.max(1, Number(limit) || 10), 100);
    const offset = (currentPage - 1) * limitPerPage;

    const countResult =
      userRecord.role === "doctor"
        ? await db
            .select({ count: sql<number>`count(distinct ${departments.id})` })
            .from(departments)
            .leftJoin(medicalServices, eq(medicalServices.departmentId, departments.id))
            .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
            .where(eq(appointmentSlots.doctorId, userId))
        : await db
            .select({ count: sql<number>`count(distinct ${departments.id})` })
            .from(departments)
            .leftJoin(medicalServices, eq(medicalServices.departmentId, departments.id))
            .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
            .leftJoin(bookings, eq(bookings.slotId, appointmentSlots.id))
            .where(eq(bookings.patientId, userId));

    const totalCount = countResult[0]?.count ?? 0;

    const departmentList =
      userRecord.role === "doctor"
        ? await db
            .select({ ...getTableColumns(departments) })
            .from(departments)
            .leftJoin(medicalServices, eq(medicalServices.departmentId, departments.id))
            .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
            .where(eq(appointmentSlots.doctorId, userId))
            .groupBy(
              departments.id,
              departments.code,
              departments.name,
              departments.description,
              departments.createdAt,
              departments.updatedAt,
            )
            .orderBy(desc(departments.createdAt))
            .limit(limitPerPage)
            .offset(offset)
        : await db
            .select({ ...getTableColumns(departments) })
            .from(departments)
            .leftJoin(medicalServices, eq(medicalServices.departmentId, departments.id))
            .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
            .leftJoin(bookings, eq(bookings.slotId, appointmentSlots.id))
            .where(eq(bookings.patientId, userId))
            .groupBy(
              departments.id,
              departments.code,
              departments.name,
              departments.description,
              departments.createdAt,
              departments.updatedAt,
            )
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
    console.error("GET /users/:id/departments error:", error);
    res.status(500).json({ message: "Failed to fetch user departments" });
  }
});

router.get("/:id/medical-services", async (req, res) => {
  try {
    const userId = req.params.id;
    const { page = 1, limit = 10 } = req.query;

    const [userRecord] = await db
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.id, userId));

    if (!userRecord) {
      return res.status(404).json({ message: "User not found" });
    }

    if (userRecord.role !== "doctor" && userRecord.role !== "patient") {
      return res.status(200).json({
        data: [],
        pagination: { page: 1, limit: 0, total: 0, totalPages: 0 },
      });
    }

    const currentPage = Math.max(1, Number(page) || 1);
    const limitPerPage = Math.min(Math.max(1, Number(limit) || 10), 100);
    const offset = (currentPage - 1) * limitPerPage;

    const countResult =
      userRecord.role === "doctor"
        ? await db
            .select({ count: sql<number>`count(distinct ${medicalServices.id})` })
            .from(medicalServices)
            .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
            .where(eq(appointmentSlots.doctorId, userId))
        : await db
            .select({ count: sql<number>`count(distinct ${medicalServices.id})` })
            .from(medicalServices)
            .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
            .leftJoin(bookings, eq(bookings.slotId, appointmentSlots.id))
            .where(eq(bookings.patientId, userId));

    const totalCount = countResult[0]?.count ?? 0;

    const services =
      userRecord.role === "doctor"
        ? await db
            .select({
              ...getTableColumns(medicalServices),
              department: { ...getTableColumns(departments) },
            })
            .from(medicalServices)
            .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
            .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
            .where(eq(appointmentSlots.doctorId, userId))
            .groupBy(
              medicalServices.id,
              medicalServices.departmentId,
              medicalServices.name,
              medicalServices.code,
              medicalServices.description,
              medicalServices.createdAt,
              medicalServices.updatedAt,
              departments.id,
              departments.code,
              departments.name,
              departments.description,
              departments.createdAt,
              departments.updatedAt,
            )
            .orderBy(desc(medicalServices.createdAt))
            .limit(limitPerPage)
            .offset(offset)
        : await db
            .select({
              ...getTableColumns(medicalServices),
              department: { ...getTableColumns(departments) },
            })
            .from(medicalServices)
            .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
            .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
            .leftJoin(bookings, eq(bookings.slotId, appointmentSlots.id))
            .where(eq(bookings.patientId, userId))
            .groupBy(
              medicalServices.id,
              medicalServices.departmentId,
              medicalServices.name,
              medicalServices.code,
              medicalServices.description,
              medicalServices.createdAt,
              medicalServices.updatedAt,
              departments.id,
              departments.code,
              departments.name,
              departments.description,
              departments.createdAt,
              departments.updatedAt,
            )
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
    console.error("GET /users/:id/medical-services error:", error);
    res.status(500).json({ message: "Failed to fetch user medical services" });
  }
});

router.get("/:id/appointment-slots", async (req, res) => {
  try {
    const userId = req.params.id;
    const { page = 1, limit = 10 } = req.query;

    const [userRecord] = await db
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.id, userId));

    if (!userRecord) {
      return res.status(404).json({ message: "User not found" });
    }

    if (userRecord.role !== "doctor" && userRecord.role !== "patient") {
      return res.status(200).json({
        data: [],
        pagination: { page: 1, limit: 0, total: 0, totalPages: 0 },
      });
    }

    const currentPage = Math.max(1, Number(page) || 1);
    const limitPerPage = Math.min(Math.max(1, Number(limit) || 10), 100);
    const offset = (currentPage - 1) * limitPerPage;

    const countResult =
      userRecord.role === "doctor"
        ? await db
            .select({ count: sql<number>`count(distinct ${appointmentSlots.id})` })
            .from(appointmentSlots)
            .where(eq(appointmentSlots.doctorId, userId))
        : await db
            .select({ count: sql<number>`count(distinct ${appointmentSlots.id})` })
            .from(appointmentSlots)
            .leftJoin(bookings, eq(bookings.slotId, appointmentSlots.id))
            .where(eq(bookings.patientId, userId));

    const totalCount = countResult[0]?.count ?? 0;

    const slots =
      userRecord.role === "doctor"
        ? await db
            .select({
              ...getTableColumns(appointmentSlots),
              medicalService: { ...getTableColumns(medicalServices) },
            })
            .from(appointmentSlots)
            .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
            .where(eq(appointmentSlots.doctorId, userId))
            .orderBy(desc(appointmentSlots.createdAt))
            .limit(limitPerPage)
            .offset(offset)
        : await db
            .select({
              ...getTableColumns(appointmentSlots),
              medicalService: { ...getTableColumns(medicalServices) },
            })
            .from(appointmentSlots)
            .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
            .leftJoin(bookings, eq(bookings.slotId, appointmentSlots.id))
            .where(eq(bookings.patientId, userId))
            .groupBy(
              appointmentSlots.id,
              appointmentSlots.serviceId,
              appointmentSlots.doctorId,
              appointmentSlots.portalCode,
              appointmentSlots.name,
              appointmentSlots.bannerCldPubId,
              appointmentSlots.bannerUrl,
              appointmentSlots.capacity,
              appointmentSlots.description,
              appointmentSlots.status,
              appointmentSlots.schedules,
              appointmentSlots.createdAt,
              appointmentSlots.updatedAt,
              medicalServices.id,
              medicalServices.departmentId,
              medicalServices.name,
              medicalServices.code,
              medicalServices.description,
              medicalServices.createdAt,
              medicalServices.updatedAt,
            )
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
    console.error("GET /users/:id/appointment-slots error:", error);
    res.status(500).json({ message: "Failed to fetch user appointment slots" });
  }
});

export default router;
