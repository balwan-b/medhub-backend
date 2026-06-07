import express from "express";
import { and, desc, eq, getTableColumns, or, sql } from "drizzle-orm";

import { db } from "../db/index.js";
import {
  appointmentSlots,
  bookings,
  departments,
  medicalServices,
} from "../db/schema/index.js";
import { user } from "../db/schema/auth.js";
import { auditError, auditInfo } from "../lib/audit.js";
import { assertCanReadStatsReport } from "../lib/authorization.js";
import { asAppError, buildClientErrorResponse } from "../lib/http.js";
import {
  doctorPublicSelection,
  patientReferenceSelection,
} from "../lib/user-selectors.js";
import { parsePositiveInt } from "../lib/validation.js";

const router = express.Router();

router.get("/overview", async (req, res) => {
  try {
    const actor = assertCanReadStatsReport(req, "overview");
    const data =
      actor.role === "admin"
        ? await buildAdminOverview()
        : await buildDoctorOverview(actor.id);

    auditInfo(req, "STATS_OVERVIEW_READ", "stats");

    res.status(200).json({ data });
  } catch (error) {
    auditError(req, "STATS_OVERVIEW_FAILED", error, "stats");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.get("/latest", async (req, res) => {
  try {
    const actor = assertCanReadStatsReport(req, "latest");
    const limit = parsePositiveInt(req.query.limit, "limit", {
      maximum: 20,
      fallback: 5,
    });

    const [latestSlots, latestDoctors, latestBookings] = await Promise.all([
      db
        .select({
          ...getTableColumns(appointmentSlots),
          medicalService: { ...getTableColumns(medicalServices) },
          doctor: doctorPublicSelection,
        })
        .from(appointmentSlots)
        .leftJoin(
          medicalServices,
          eq(appointmentSlots.serviceId, medicalServices.id),
        )
        .leftJoin(user, eq(appointmentSlots.doctorId, user.id))
        .where(actor.role === "doctor" ? eq(appointmentSlots.doctorId, actor.id) : undefined)
        .orderBy(desc(appointmentSlots.createdAt))
        .limit(limit),
      db
        .select(doctorPublicSelection)
        .from(user)
        .where(actor.role === "doctor" ? eq(user.id, actor.id) : eq(user.role, "doctor"))
        .orderBy(desc(user.createdAt))
        .limit(limit),
      db
        .select({
          ...getTableColumns(bookings),
          appointmentSlot: { ...getTableColumns(appointmentSlots) },
          patient: patientReferenceSelection,
        })
        .from(bookings)
        .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
        .leftJoin(user, eq(bookings.patientId, user.id))
        .where(actor.role === "doctor" ? eq(appointmentSlots.doctorId, actor.id) : undefined)
        .orderBy(desc(bookings.createdAt))
        .limit(limit),
    ]);

    auditInfo(req, "STATS_LATEST_READ", "stats", { limit });

    res.status(200).json({
      data: {
        latestAppointmentSlots: latestSlots,
        latestDoctors,
        latestBookings,
      },
    });
  } catch (error) {
    auditError(req, "STATS_LATEST_FAILED", error, "stats");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

router.get("/charts", async (req, res) => {
  try {
    const actor = assertCanReadStatsReport(req, "charts");
    const [usersByRole, servicesByDepartment, slotsByService] =
      await Promise.all([
        actor.role === "admin"
          ? db
              .select({
                role: user.role,
                total: sql<number>`count(*)`,
              })
              .from(user)
              .groupBy(user.role)
          : db
              .select({
                role: sql<"doctor" | "patient">`case when ${user.role} = 'doctor' then 'doctor' else 'patient' end`,
                total: sql<number>`count(distinct ${user.id})`,
              })
              .from(user)
              .leftJoin(bookings, eq(user.id, bookings.patientId))
              .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
              .where(
                or(eq(user.id, actor.id), and(eq(user.role, "patient"), eq(appointmentSlots.doctorId, actor.id))),
              )
              .groupBy(sql`case when ${user.role} = 'doctor' then 'doctor' else 'patient' end`),
        db
          .select({
            departmentId: departments.id,
            departmentName: departments.name,
            totalMedicalServices: sql<number>`count(${medicalServices.id})`,
          })
          .from(departments)
          .leftJoin(
            medicalServices,
            eq(medicalServices.departmentId, departments.id),
          )
          .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
          .where(actor.role === "doctor" ? eq(appointmentSlots.doctorId, actor.id) : undefined)
          .groupBy(departments.id),
        db
          .select({
            serviceId: medicalServices.id,
            serviceName: medicalServices.name,
            totalAppointmentSlots: sql<number>`count(${appointmentSlots.id})`,
          })
          .from(medicalServices)
          .leftJoin(
            appointmentSlots,
            eq(appointmentSlots.serviceId, medicalServices.id),
          )
          .where(actor.role === "doctor" ? eq(appointmentSlots.doctorId, actor.id) : undefined)
          .groupBy(medicalServices.id),
      ]);

    auditInfo(req, "STATS_CHARTS_READ", "stats");

    res.status(200).json({
      data: {
        usersByRole,
        servicesByDepartment,
        slotsByService,
      },
    });
  } catch (error) {
    auditError(req, "STATS_CHARTS_FAILED", error, "stats");
    const response = buildClientErrorResponse(asAppError(error));
    res.status(response.statusCode).json(response.body);
  }
});

export default router;

const buildAdminOverview = async () => {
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

  return {
    users: usersCount[0]?.count ?? 0,
    doctors: doctorsCount[0]?.count ?? 0,
    patients: patientsCount[0]?.count ?? 0,
    admins: adminsCount[0]?.count ?? 0,
    medicalServices: servicesCount[0]?.count ?? 0,
    departments: departmentsCount[0]?.count ?? 0,
    appointmentSlots: slotsCount[0]?.count ?? 0,
    bookings: bookingsCount[0]?.count ?? 0,
  };
};

const buildDoctorOverview = async (doctorId: string) => {
  const [slotsCount, activeSlotsCount, bookingsCount, patientsCount, servicesCount, departmentsCount] =
    await Promise.all([
      db
        .select({ count: sql<number>`count(*)` })
        .from(appointmentSlots)
        .where(eq(appointmentSlots.doctorId, doctorId)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(appointmentSlots)
        .where(and(eq(appointmentSlots.doctorId, doctorId), eq(appointmentSlots.status, "active"))),
      db
        .select({ count: sql<number>`count(*)` })
        .from(bookings)
        .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
        .where(eq(appointmentSlots.doctorId, doctorId)),
      db
        .select({ count: sql<number>`count(distinct ${bookings.patientId})` })
        .from(bookings)
        .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
        .where(eq(appointmentSlots.doctorId, doctorId)),
      db
        .select({ count: sql<number>`count(distinct ${medicalServices.id})` })
        .from(medicalServices)
        .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
        .where(eq(appointmentSlots.doctorId, doctorId)),
      db
        .select({ count: sql<number>`count(distinct ${departments.id})` })
        .from(departments)
        .leftJoin(medicalServices, eq(medicalServices.departmentId, departments.id))
        .leftJoin(appointmentSlots, eq(appointmentSlots.serviceId, medicalServices.id))
        .where(eq(appointmentSlots.doctorId, doctorId)),
    ]);

  return {
    assignedDoctorScope: true,
    appointmentSlots: slotsCount[0]?.count ?? 0,
    activeAppointmentSlots: activeSlotsCount[0]?.count ?? 0,
    bookings: bookingsCount[0]?.count ?? 0,
    uniquePatients: patientsCount[0]?.count ?? 0,
    medicalServices: servicesCount[0]?.count ?? 0,
    departments: departmentsCount[0]?.count ?? 0,
  };
};
