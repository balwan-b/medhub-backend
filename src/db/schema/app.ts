import { relations } from "drizzle-orm";
import {
  integer,
  jsonb,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const timestamps = {
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
};

export const appointmentStatusEnum = pgEnum("appointment_status", [
  "active", // Clinic/Shift is open for bookings
  "inactive", // Shift temporarily paused
  "archived", // Shift/Clinic cycle completed
]);

// 1. Departments (e.g., Cardiology, Pediatrics, Orthopedics)
export const departments = pgTable("departments", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  code: varchar("code", { length: 50 }).notNull().unique(), // e.g., "CARD-01"
  name: varchar("name", { length: 255 }).notNull(), // e.g., "Cardiology Department"
  description: text("description"),

  ...timestamps,
});

// 2. Medical Services (Echo Cardiogram, General Checkup)
export const medicalServices = pgTable(
  "medical_services",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    departmentId: integer("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "restrict" }),

    name: varchar("name", { length: 255 }).notNull(),
    code: varchar("code", { length: 50 }).notNull().unique(), // e.g., "ECHO-V1"
    description: text("description"),

    ...timestamps,
  },
  (table) => ({
    departmentIdIdx: index("services_department_id_idx").on(table.departmentId),
  }),
);

// 3. Appointment Slots / Shifts
// This is a session managed by a Doctor where Patients book slots
export const appointmentSlots = pgTable(
  "appointment_slots",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    serviceId: integer("service_id")
      .notNull()
      .references(() => medicalServices.id, { onDelete: "cascade" }),
    doctorId: text("doctor_id") // References user table where role = 'doctor'
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),

    //  Used for instant check-in or shared digital portal routing
    portalCode: varchar("portal_code", { length: 50 }).notNull().unique(),
    name: varchar("name", { length: 255 }).notNull(), // e.g., "Morning OPD Rotation A"
    bannerCldPubId: text("banner_cld_pub_id"),
    bannerUrl: text("banner_url"),
    capacity: integer("capacity").notNull().default(20), // Max patient appointments allowed
    description: text("description"),
    status: appointmentStatusEnum("status").notNull().default("active"),
    schedules: jsonb("schedules").notNull(), // Store arrays of structural shifts e.g., [{ day: "Monday", start: "09:00", end: "13:00" }]

    ...timestamps,
  },
  (table) => ({
    serviceIdIdx: index("slots_service_id_idx").on(table.serviceId),
    doctorIdIdx: index("slots_doctor_id_idx").on(table.doctorId),
  }),
);

// 4. Bookings (Patient books into a Doctor's Shift/Appointment Slot)
export const bookings = pgTable(
  "bookings",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

    patientId: text("patient_id") // References user table where role = 'patient'
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    slotId: integer("slot_id")
      .notNull()
      .references(() => appointmentSlots.id, { onDelete: "cascade" }),

    ...timestamps,
  },
  (table) => ({
    patientIdIdx: index("bookings_patient_id_idx").on(table.patientId),
    slotIdIdx: index("bookings_slot_id_idx").on(table.slotId),
    patientSlotUnique: index("bookings_patient_slot_unique").on(
      table.patientId,
      table.slotId,
    ),
  }),
);

/* ==========================================================================
   RELATIONS DEFINITIONS (Maintains identical relationship logic)
   ========================================================================== */

export const departmentsRelations = relations(departments, ({ many }) => ({
  medicalServices: many(medicalServices),
}));

export const medicalServicesRelations = relations(
  medicalServices,
  ({ one, many }) => ({
    department: one(departments, {
      fields: [medicalServices.departmentId],
      references: [departments.id],
    }),
    appointmentSlots: many(appointmentSlots),
  }),
);

export const appointmentSlotsRelations = relations(
  appointmentSlots,
  ({ one, many }) => ({
    medicalService: one(medicalServices, {
      fields: [appointmentSlots.serviceId],
      references: [medicalServices.id],
    }),
    doctor: one(user, {
      fields: [appointmentSlots.doctorId],
      references: [user.id],
    }),
    bookings: many(bookings),
  }),
);

export const bookingsRelations = relations(bookings, ({ one }) => ({
  patient: one(user, {
    fields: [bookings.patientId],
    references: [user.id],
  }),
  appointmentSlot: one(appointmentSlots, {
    fields: [bookings.slotId],
    references: [appointmentSlots.id],
  }),
}));

/* ==========================================================================
   TYPE EXPORTS FOR APPLICATION DEV
   ========================================================================== */

export type Department = typeof departments.$inferSelect;
export type NewDepartment = typeof departments.$inferInsert;

export type MedicalService = typeof medicalServices.$inferSelect;
export type NewMedicalService = typeof medicalServices.$inferInsert;

export type AppointmentSlot = typeof appointmentSlots.$inferSelect;
export type NewAppointmentSlot = typeof appointmentSlots.$inferInsert;

export type Booking = typeof bookings.$inferSelect;
export type NewBooking = typeof bookings.$inferInsert;
