import "dotenv/config";
import { hashPassword } from "better-auth/crypto";

import { db } from "../db/index.js";
import { pgPool } from "../db/pg.js";
import {
  account,
  appointmentSlots,
  bookings,
  departments,
  medicalServices,
  user,
  verification,
} from "../db/schema/index.js";

type DemoCredentialUser = {
  id: string;
  name: string;
  email: string;
  password: string;
  role: "admin" | "doctor" | "patient";
  image?: string;
};

const demoPasswords = {
  admin: process.env.MEDHUB_DEMO_ADMIN_PASSWORD ?? "MedHubAdmin123!",
  doctor: process.env.MEDHUB_DEMO_DOCTOR_PASSWORD ?? "MedHubDoctor123!",
  patient: process.env.MEDHUB_DEMO_PATIENT_PASSWORD ?? "MedHubPatient123!",
} as const;

const demoUsers: DemoCredentialUser[] = [
  {
    id: "admin_demo_1",
    name: "Avery Admin",
    email: "admin@medhub.demo",
    password: demoPasswords.admin,
    role: "admin",
  },
  {
    id: "doctor_demo_1",
    name: "Dr. Maya Rao",
    email: "maya.rao@medhub.demo",
    password: demoPasswords.doctor,
    role: "doctor",
  },
  {
    id: "doctor_demo_2",
    name: "Dr. Arjun Mehta",
    email: "arjun.mehta@medhub.demo",
    password: demoPasswords.doctor,
    role: "doctor",
  },
  {
    id: "patient_demo_1",
    name: "Priya Sharma",
    email: "priya.sharma@medhub.demo",
    password: demoPasswords.patient,
    role: "patient",
  },
  {
    id: "patient_demo_2",
    name: "Rahul Verma",
    email: "rahul.verma@medhub.demo",
    password: demoPasswords.patient,
    role: "patient",
  },
];

const cloudinaryDemoBanner =
  "https://res.cloudinary.com/demo/image/upload/sample.jpg";

const resetDatabase = async () => {
  await pgPool.query(`
    TRUNCATE TABLE
      "account",
      "session",
      "verification",
      "bookings",
      "appointment_slots",
      "medical_services",
      "departments",
      "user"
    RESTART IDENTITY CASCADE
  `);
};

const seedUsers = async () => {
  const hashedPasswords = await Promise.all(
    demoUsers.map(async (demoUser) => ({
      ...demoUser,
      passwordHash: await hashPassword(demoUser.password),
    })),
  );

  await db.insert(user).values(
    hashedPasswords.map((demoUser) => ({
      id: demoUser.id,
      name: demoUser.name,
      email: demoUser.email,
      emailVerified: true,
      image: demoUser.image ?? null,
      role: demoUser.role,
      imageCldPubId: null,
    })),
  );

  await db.insert(account).values(
    hashedPasswords.map((demoUser, index) => ({
      id: `account_demo_${index + 1}`,
      accountId: demoUser.id,
      providerId: "credential",
      userId: demoUser.id,
      password: demoUser.passwordHash,
    })),
  );
};

const seedClinicalData = async () => {
  const [cardiology, dermatology] = await db
    .insert(departments)
    .values([
      {
        code: "CARD-01",
        name: "Cardiology",
        description: "Outpatient and follow-up cardiac care.",
      },
      {
        code: "DERM-01",
        name: "Dermatology",
        description: "Skin, allergy, and lesion review services.",
      },
    ])
    .returning();

  const [echoReview, stressConsult, dermConsult] = await db
    .insert(medicalServices)
    .values([
      {
        departmentId: cardiology!.id,
        code: "CARD-ECHO",
        name: "Echo Review Clinic",
        description: "Cardiology follow-up reviews for echo and ECG findings.",
      },
      {
        departmentId: cardiology!.id,
        code: "CARD-CONSULT",
        name: "Stress Test Consultation",
        description: "Cardiology consultation for chest pain and exertion symptoms.",
      },
      {
        departmentId: dermatology!.id,
        code: "DERM-CONSULT",
        name: "Dermatology Consultation",
        description: "Consultation for rashes, lesions, and chronic skin concerns.",
      },
    ])
    .returning();

  const [slotOne, slotTwo, slotThree] = await db
    .insert(appointmentSlots)
    .values([
      {
        serviceId: echoReview!.id,
        doctorId: "doctor_demo_1",
        portalCode: "CARDA23",
        name: "Morning Cardiology OPD",
        bannerUrl: cloudinaryDemoBanner,
        bannerCldPubId: "uploads/demo-cardiology-banner",
        capacity: 12,
        description: "Morning follow-up block for cardiac review patients.",
        status: "active",
        schedules: [{ day: "Monday", startTime: "09:00", endTime: "12:00" }],
      },
      {
        serviceId: stressConsult!.id,
        doctorId: "doctor_demo_1",
        portalCode: "CARDP45",
        name: "Afternoon Stress Consults",
        bannerUrl: cloudinaryDemoBanner,
        bannerCldPubId: "uploads/demo-stress-banner",
        capacity: 8,
        description: "Afternoon consult block for stress-test evaluations.",
        status: "active",
        schedules: [{ day: "Wednesday", startTime: "14:00", endTime: "17:00" }],
      },
      {
        serviceId: dermConsult!.id,
        doctorId: "doctor_demo_2",
        portalCode: "DERM678",
        name: "Dermatology Review Block",
        bannerUrl: cloudinaryDemoBanner,
        bannerCldPubId: "uploads/demo-derm-banner",
        capacity: 10,
        description: "General dermatology review clinic for ongoing care plans.",
        status: "active",
        schedules: [{ day: "Friday", startTime: "10:00", endTime: "13:00" }],
      },
    ])
    .returning();

  await db.insert(bookings).values([
    {
      patientId: "patient_demo_1",
      slotId: slotOne!.id,
    },
    {
      patientId: "patient_demo_2",
      slotId: slotOne!.id,
    },
    {
      patientId: "patient_demo_1",
      slotId: slotThree!.id,
    },
    {
      patientId: "patient_demo_2",
      slotId: slotTwo!.id,
    },
  ]);
};

const seedVerificationData = async () => {
  await db.insert(verification).values({
    id: "verification_demo_1",
    identifier: "seeded-demo-data",
    value: "seeded",
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });
};

const main = async () => {
  try {
    await resetDatabase();
    await seedUsers();
    await seedClinicalData();
    await seedVerificationData();

    console.log("MedHub database reset complete. Seeded local demo accounts:");
    for (const demoUser of demoUsers) {
      console.log(`- ${demoUser.role}: ${demoUser.email}`);
    }
    console.log(
      "Override local-only demo passwords with MEDHUB_DEMO_ADMIN_PASSWORD, MEDHUB_DEMO_DOCTOR_PASSWORD, and MEDHUB_DEMO_PATIENT_PASSWORD when needed.",
    );
  } finally {
    await pgPool.end();
  }
};

void main();
