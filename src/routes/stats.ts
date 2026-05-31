import express from "express";
import { desc, eq, getTableColumns, sql } from "drizzle-orm";

import { db } from "../db/index.js";
import {
  appointmentSlots,
  bookings,
  departments,
  medicalServices,
} from "../db/schema/index.js";
import { user } from "../db/schema/auth.js";

const router = express.Router();

router.get("/overview", async (_req, res) => {
  try {
    const [
      usersCount,
      doctorsCount,
      patientsCount,
      adminsCount,
      servicesCount,
      departmentsCount,
      slotsCount,
      bookingsCount,
    ] = await Promise.all([
      db.select({ count: sql<number>`count(*)` }).from(user),
      db
        .select({ count: sql<number>`count(*)` })
        .from(user)
        .where(eq(user.role, "doctor")),
      db
        .select({ count: sql<number>`count(*)` })
        .from(user)
        .where(eq(user.role, "patient")),
      db
        .select({ count: sql<number>`count(*)` })
        .from(user)
        .where(eq(user.role, "admin")),
      db.select({ count: sql<number>`count(*)` }).from(medicalServices),
      db.select({ count: sql<number>`count(*)` }).from(departments),
      db.select({ count: sql<number>`count(*)` }).from(appointmentSlots),
      db.select({ count: sql<number>`count(*)` }).from(bookings),
    ]);

    res.status(200).json({
      data: {
        users: usersCount[0]?.count ?? 0,
        doctors: doctorsCount[0]?.count ?? 0,
        patients: patientsCount[0]?.count ?? 0,
        admins: adminsCount[0]?.count ?? 0,
        medicalServices: servicesCount[0]?.count ?? 0,
        departments: departmentsCount[0]?.count ?? 0,
        appointmentSlots: slotsCount[0]?.count ?? 0,
        bookings: bookingsCount[0]?.count ?? 0,
      },
    });
  } catch (error) {
    console.error("GET /stats/overview error:", error);
    res.status(500).json({ message: "Failed to fetch overview stats" });
  }
});

router.get("/latest", async (req, res) => {
  try {
    const limit = Math.max(1, Number(req.query.limit) || 5);

    const [latestSlots, latestDoctors, latestBookings] = await Promise.all([
      db
        .select({
          ...getTableColumns(appointmentSlots),
          medicalService: { ...getTableColumns(medicalServices) },
          doctor: { ...getTableColumns(user) },
        })
        .from(appointmentSlots)
        .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
        .leftJoin(user, eq(appointmentSlots.doctorId, user.id))
        .orderBy(desc(appointmentSlots.createdAt))
        .limit(limit),
      db
        .select()
        .from(user)
        .where(eq(user.role, "doctor"))
        .orderBy(desc(user.createdAt))
        .limit(limit),
      db
        .select({
          ...getTableColumns(bookings),
          appointmentSlot: { ...getTableColumns(appointmentSlots) },
          patient: { ...getTableColumns(user) },
        })
        .from(bookings)
        .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
        .leftJoin(user, eq(bookings.patientId, user.id))
        .orderBy(desc(bookings.createdAt))
        .limit(limit),
    ]);

    res.status(200).json({
      data: {
        latestAppointmentSlots: latestSlots,
        latestDoctors,
        latestBookings,
      },
    });
  } catch (error) {
    console.error("GET /stats/latest error:", error);
    res.status(500).json({ message: "Failed to fetch latest stats" });
  }
});

router.get("/charts", async (_req, res) => {
  try {
    const [usersByRole, servicesByDepartment, slotsByService] = await Promise.all([
      db
        .select({
          role: user.role,
          total: sql<number>`count(*)`,
        })
        .from(user)
        .groupBy(user.role),
      db
        .select({
          departmentId: departments.id,
          departmentName: departments.name,
          totalMedicalServices: sql<number>`count(${medicalServices.id})`,
        })
        .from(departments)
        .leftJoin(medicalServices, eq(medicalServices.departmentId, departments.id))
        .groupBy(departments.id),
      db
        .select({
          serviceId: medicalServices.id,
          serviceName: medicalServices.name,
          totalAppointmentSlots: sql<number>`count(${appointmentSlots.id})`,
        })
        .from(medicalServices)
        .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
        .groupBy(medicalServices.id),
    ]);

    res.status(200).json({
      data: {
        usersByRole,
        servicesByDepartment,
        slotsByService,
      },
    });
  } catch (error) {
    console.error("GET /stats/charts error:", error);
    res.status(500).json({ message: "Failed to fetch chart stats" });
  }
});

export default router;
