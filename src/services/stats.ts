import type { Request } from "express";
import { and, desc, eq, getTableColumns, or, sql } from "drizzle-orm";

import { db } from "../db/index.js";
import {
  appointmentSlots,
  bookings,
  departments,
  medicalServices,
} from "../db/schema/index.js";
import { user } from "../db/schema/auth.js";
import { assertCanReadStatsReport } from "../lib/authorization.js";

// Simple in-memory TTL cache for lightweight metrics
const cache = new Map<string, { expiresAt: number; value: unknown }>();
const getCached = async <T>(
  key: string,
  ttlMs: number,
  compute: () => Promise<T>,
) => {
  const entry = cache.get(key) as { expiresAt: number; value: T } | undefined;
  const now = Date.now();
  if (entry && entry.expiresAt > now) return entry.value as T;
  const value = await compute();
  cache.set(key, { value, expiresAt: now + ttlMs });
  return value;
};

export const getOverview = async (req: Request) => {
  const actor = assertCanReadStatsReport(req, "overview");
  if (actor.role === "admin") return getAdminOverview();
  return getDoctorOverview(actor.id);
};

export const getLatest = async (req: Request, limit = 5) => {
  const actor = assertCanReadStatsReport(req, "latest");

  return getCached(
    `stats:latest:${actor.role}:${actor.id}:${limit}`,
    10_000,
    async () => {
      const [latestSlots, latestDoctors, latestBookings] = await Promise.all([
        db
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
          .where(
            actor.role === "doctor"
              ? eq(appointmentSlots.doctorId, actor.id)
              : undefined,
          )
          .orderBy(desc(appointmentSlots.createdAt))
          .limit(limit),
        db
          .select({ ...getTableColumns(user) })
          .from(user)
          .where(
            actor.role === "doctor"
              ? eq(user.id, actor.id)
              : eq(user.role, "doctor"),
          )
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
          .where(
            actor.role === "doctor"
              ? eq(appointmentSlots.doctorId, actor.id)
              : undefined,
          )
          .orderBy(desc(bookings.createdAt))
          .limit(limit),
      ]);

      return {
        latestAppointmentSlots: latestSlots,
        latestDoctors,
        latestBookings,
      };
    },
  );
};

export const getCharts = async (req: Request) => {
  const actor = assertCanReadStatsReport(req, "charts");

  return getCached(
    `stats:charts:${actor.role}:${actor.id}`,
    20_000,
    async () => {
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
                  role: sql<
                    "doctor" | "patient"
                  >`case when ${user.role} = 'doctor' then 'doctor' else 'patient' end`,
                  total: sql<number>`count(distinct ${user.id})`,
                })
                .from(user)
                .leftJoin(bookings, eq(user.id, bookings.patientId))
                .leftJoin(
                  appointmentSlots,
                  eq(bookings.slotId, appointmentSlots.id),
                )
                .where(
                  or(
                    eq(user.id, actor.id),
                    and(
                      eq(user.role, "patient"),
                      eq(appointmentSlots.doctorId, actor.id),
                    ),
                  ),
                )
                .groupBy(
                  sql`case when ${user.role} = 'doctor' then 'doctor' else 'patient' end`,
                ),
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
            .leftJoin(
              appointmentSlots,
              eq(appointmentSlots.serviceId, medicalServices.id),
            )
            .where(
              actor.role === "doctor"
                ? eq(appointmentSlots.doctorId, actor.id)
                : undefined,
            )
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
            .where(
              actor.role === "doctor"
                ? eq(appointmentSlots.doctorId, actor.id)
                : undefined,
            )
            .groupBy(medicalServices.id),
        ]);

      return {
        usersByRole,
        servicesByDepartment,
        slotsByService,
      };
    },
  );
};

const getAdminOverview = async () => {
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

const getDoctorOverview = async (doctorId: string) => {
  const [
    slotsCount,
    activeSlotsCount,
    bookingsCount,
    patientsCount,
    servicesCount,
    departmentsCount,
  ] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(appointmentSlots)
      .where(eq(appointmentSlots.doctorId, doctorId)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(appointmentSlots)
      .where(
        and(
          eq(appointmentSlots.doctorId, doctorId),
          eq(appointmentSlots.status, "active"),
        ),
      ),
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
      .leftJoin(
        appointmentSlots,
        eq(appointmentSlots.serviceId, medicalServices.id),
      )
      .where(eq(appointmentSlots.doctorId, doctorId)),
    db
      .select({ count: sql<number>`count(distinct ${departments.id})` })
      .from(departments)
      .leftJoin(
        medicalServices,
        eq(medicalServices.departmentId, departments.id),
      )
      .leftJoin(
        appointmentSlots,
        eq(appointmentSlots.serviceId, medicalServices.id),
      )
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
