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

const timestamps = {
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
};

// 1. Departments (e.g., Cardiology, Pediatrics, Orthopedics)
export const departments = pgTable("departments", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  code: varchar("code", { length: 50 }).notNull().unique(), // e.g., "CARD-01"
  name: varchar("name", { length: 255 }).notNull(), // e.g., "Cardiology Department"
  description: text("description"),

  ...timestamps,
});

// 2. Medical Services (Echo Cardiogram, General Checkup)
export const medicalServices = pgTable("medical_services", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),

  departmentId: integer("department_id")
    .notNull()
    .references(() => departments.id, { onDelete: "restrict" }),

  name: varchar("name", { length: 255 }).notNull(),
  code: varchar("code", { length: 50 }).notNull().unique(), // e.g., "ECHO-V1"
  description: text("description"),

  ...timestamps,
});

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
  }),
);

/* ==========================================================================
   TYPE EXPORTS FOR APPLICATION DEV
   ========================================================================== */

export type Department = typeof departments.$inferSelect;
export type NewDepartment = typeof departments.$inferInsert;

export type MedicalService = typeof medicalServices.$inferSelect;
export type NewMedicalService = typeof medicalServices.$inferInsert;
