import express from "express";
import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";
import { departments, medicalServices } from "../db/schema";
import { db } from "../db";

const router = express.Router();

// Get all medical services with optional search, filtering, and pagination
router.get("/", async (req, res) => {
  try {
    const { search, department, page = 1, limit = 10 } = req.query;

    const currentPage = Math.max(1, parseInt(String(page), 10) || 1);
    const limitPerPage = Math.min(
      Math.max(1, parseInt(String(limit), 10) || 10),
      100,
    ); // Limit to 100 max to prevent abuse

    const offset = (currentPage - 1) * limitPerPage;

    const filterConditions = [];

    // If search query exists, filter by medical service name OR service code
    if (search) {
      filterConditions.push(
        or(
          ilike(medicalServices.name, `%${search}%`),
          ilike(medicalServices.code, `%${search}%`),
        ),
      );
    }

    // If department filter exists, match clinical department name OR code safely
    if (department) {
      // 1. Sanitize the user input against SQL wildcard injections
      const sanitizedDept = `%${String(department).replace(/[%_]/g, "\\$&")}%`;

      // 2. Query both fields using the safely prepared pattern
      filterConditions.push(
        or(
          ilike(departments.name, sanitizedDept),
          ilike(departments.code, sanitizedDept),
        ),
      );
    }

    // Combine all filters using AND if any exist
    const whereClause =
      filterConditions.length > 0 ? and(...filterConditions) : undefined;

    // Count total matching services for accurate pagination controls
    const countResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(medicalServices)
      .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
      .where(whereClause);

    const totalCount = countResult[0]?.count ?? 0;

    // Fetch paginated clinical services with their relative parent department attributes
    const servicesList = await db
      .select({
        ...getTableColumns(medicalServices),
        department: { ...getTableColumns(departments) },
      })
      .from(medicalServices)
      .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
      .where(whereClause)
      .orderBy(desc(medicalServices.createdAt))
      .limit(limitPerPage)
      .offset(offset);

    res.status(200).json({
      data: servicesList,
      pagination: {
        page: currentPage,
        limit: limitPerPage,
        total: totalCount,
        totalPages: Math.ceil(totalCount / limitPerPage),
      },
    });
  } catch (e) {
    console.error(`GET /medical-services error: ${e}`);
    res.status(500).json({ error: "Failed to retrieve medical services" });
  }
});

router.post("/", async (req, res) => {
  try {
    const { departmentId, code, name, description } = req.body;

    if (!departmentId || !code || !name) {
      return res
        .status(400)
        .json({ message: "departmentId, code and name are required" });
    }

    const [createdService] = await db
      .insert(medicalServices)
      .values({
        departmentId: Number(departmentId),
        code,
        name,
        description,
      })
      .returning({ id: medicalServices.id });

    res.status(201).json({ data: createdService });
  } catch (e) {
    console.error(`POST /medical-services error: ${e}`);
    res.status(500).json({ message: "Failed to create medical service" });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const serviceId = Number(req.params.id);

    if (!Number.isFinite(serviceId)) {
      return res.status(400).json({ message: "Invalid medical service id" });
    }

    const [service] = await db
      .select({
        ...getTableColumns(medicalServices),
        department: { ...getTableColumns(departments) },
      })
      .from(medicalServices)
      .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
      .where(eq(medicalServices.id, serviceId));

    if (!service) {
      return res.status(404).json({ message: "Medical service not found" });
    }

    res.status(200).json({ data: service });
  } catch (e) {
    console.error(`GET /medical-services/:id error: ${e}`);
    res.status(500).json({ message: "Failed to retrieve medical service" });
  }
});

export default router;
