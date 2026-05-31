import express from "express";
import { and, eq, getTableColumns } from "drizzle-orm";

import { db } from "../db/index.js";
import {
  appointmentSlots,
  bookings,
  departments,
  medicalServices,
} from "../db/schema/index.js";
import { user } from "../db/schema/auth.js";

const router = express.Router();

const getBookingDetails = async (bookingId: number) => {
  const [booking] = await db
    .select({
      ...getTableColumns(bookings),
      appointmentSlot: { ...getTableColumns(appointmentSlots) },
      medicalService: { ...getTableColumns(medicalServices) },
      department: { ...getTableColumns(departments) },
      doctor: { ...getTableColumns(user) },
    })
    .from(bookings)
    .leftJoin(appointmentSlots, eq(bookings.slotId, appointmentSlots.id))
    .leftJoin(medicalServices, eq(appointmentSlots.serviceId, medicalServices.id))
    .leftJoin(departments, eq(medicalServices.departmentId, departments.id))
    .leftJoin(user, eq(appointmentSlots.doctorId, user.id))
    .where(eq(bookings.id, bookingId));

  return booking;
};

router.post("/", async (req, res) => {
  try {
    const { slotId, patientId } = req.body;

    if (!slotId || !patientId) {
      return res
        .status(400)
        .json({ message: "slotId and patientId are required" });
    }

    const [slot] = await db
      .select()
      .from(appointmentSlots)
      .where(eq(appointmentSlots.id, Number(slotId)));

    if (!slot) {
      return res.status(404).json({ message: "Appointment slot not found" });
    }

    const [patient] = await db
      .select()
      .from(user)
      .where(eq(user.id, patientId));

    if (!patient) {
      return res.status(404).json({ message: "Patient not found" });
    }

    const [existingBooking] = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.slotId, Number(slotId)), eq(bookings.patientId, patientId)));

    if (existingBooking) {
      return res
        .status(409)
        .json({ message: "Patient already booked for this appointment slot" });
    }

    const [createdBooking] = await db
      .insert(bookings)
      .values({ slotId: Number(slotId), patientId })
      .returning({ id: bookings.id });

    if (!createdBooking) {
      return res.status(500).json({ message: "Failed to create booking" });
    }

    const booking = await getBookingDetails(createdBooking.id);

    res.status(201).json({ data: booking });
  } catch (error) {
    console.error("POST /bookings error:", error);
    res.status(500).json({ message: "Failed to create booking" });
  }
});

router.post("/join", async (req, res) => {
  try {
    const { portalCode, patientId } = req.body;

    if (!portalCode || !patientId) {
      return res
        .status(400)
        .json({ message: "portalCode and patientId are required" });
    }

    const [slot] = await db
      .select()
      .from(appointmentSlots)
      .where(eq(appointmentSlots.portalCode, String(portalCode)));

    if (!slot) {
      return res.status(404).json({ message: "Appointment slot not found" });
    }

    const [existingBooking] = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.slotId, slot.id), eq(bookings.patientId, patientId)));

    if (existingBooking) {
      return res
        .status(409)
        .json({ message: "Patient already booked for this appointment slot" });
    }

    const [createdBooking] = await db
      .insert(bookings)
      .values({ slotId: slot.id, patientId })
      .returning({ id: bookings.id });

    if (!createdBooking) {
      return res.status(500).json({ message: "Failed to create booking" });
    }

    const booking = await getBookingDetails(createdBooking.id);

    res.status(201).json({ data: booking });
  } catch (error) {
    console.error("POST /bookings/join error:", error);
    res.status(500).json({ message: "Failed to book appointment slot" });
  }
});

export default router;
