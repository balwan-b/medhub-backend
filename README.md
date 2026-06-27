# MedHub

MedHub is a clinic and hospital operations portfolio project built by re-architecting a generic CRUD foundation into a healthcare-oriented platform. It uses an Express + Drizzle + PostgreSQL backend and a Refine + React + Tailwind frontend to model departments, medical services, appointment slots, bookings, clinician workflows, and operational dashboards.

This project is strongest when positioned as a healthcare operations platform rather than a full EHR. The value is in the migration story, the domain adaptation, and the production-minded hardening work layered onto the original MVP shape.

## Why This Project Stands Out

- Migrated and re-architected a generic application into a domain-specific healthcare operations platform
- Implemented typed full-stack CRUD with auth, RBAC, audit logging, and scheduling workflows
- Built with Express, Drizzle ORM, PostgreSQL, Refine, Arcjet, Tailwind CSS, React Hook Form, and Zod
- Focused on operational safety, validation, transaction-safe booking, and healthcare-oriented UX patterns

## Stack

- `medhub-backend`: Express, Better Auth, Drizzle ORM, Neon Postgres, Arcjet
- `medhub-frontend`: React 19, Refine, React Hook Form, Zod, Tailwind CSS

## Architecture

```text
Patient / Doctor / Admin
          |
          v
   React + Refine Frontend
   - role-aware dashboards
   - scheduling workflows
   - guarded signup/login
          |
          v
   Data Provider + Resource Adapters
          |
          v
   Express API
   - routes = transport adapters
   - services = domain logic
   - lib = auth, RBAC, audit, validation, DTO shaping
          |
          v
   Drizzle ORM + PostgreSQL
   - users / sessions
   - departments
   - medical services
   - appointment slots
   - bookings
```

## What This Project Demonstrates

- typed full-stack CRUD across operational healthcare entities
- request-aware RBAC and actor-scoped data access
- endpoint-tiered API protection with Arcjet
- structured clinical audit logging and centralized error handling
- healthcare-oriented validation and safer text normalization
- transaction-safe booking writes with retry handling for serialization conflicts
- role-specific dashboards and guided scheduling flows
- loading, empty, and error states across scheduling and booking workflows

## Backend Design Notes

- Transport concerns live in `medhub-backend/src/routes`.
- Domain logic is increasingly pushed into `medhub-backend/src/services`.
- Validation and sanitization are centralized in `medhub-backend/src/lib/validation.ts`.
- Shared field policies live in `medhub-backend/src/lib/field-policies.ts`.
- Authorization and RBAC checks are centralized in `medhub-backend/src/lib/authorization.ts`.
- Audit helpers in `medhub-backend/src/lib/audit.ts` emit structured logs for slot, booking, identity, and analytics access patterns.
- DTO shaping and identity minimization are handled through `medhub-backend/src/lib/user-selectors.ts`.
- Shared response helpers live in `medhub-backend/src/lib/api-response.ts`.

## Frontend Design Notes

- Refine resources are adapted through `medhub-frontend/src/providers/data.ts` and `medhub-frontend/src/lib/resource-adapters.ts`.
- Form validation is centralized in `medhub-frontend/src/lib/schema.ts`.
- Shared validation constants live in `medhub-frontend/src/lib/field-policies.ts`.
- Clinical UI presentation rules are defined in `medhub-frontend/src/lib/clinical.ts`.
- Dashboards, booking flows, and appointment slot creation have been rewritten to feel more healthcare-operational than generic admin CRUD.

## RBAC Model

- `patient`
  - can book and join only for their own session identity
  - can view active slots and their own related care records
  - can access their own booking-derived lifecycle, billing stub, and treatment summary
- `doctor`
  - can create appointment slots only for their own practitioner identity
  - can view their own inactive or archived slots
  - can access scoped analytics, practitioner queue, and assigned slot inventory
- `admin`
  - can manage departments and medical services
  - can create staff-directed bookings
  - can access full operational analytics and broader directory scope

## Security Posture

What is already hardened:

- public `admin` self-signup is blocked on frontend and backend
- public staff and `admin` self-signup is blocked; public registration is patient-only
- backend failures return sanitized `{ code, message }` payloads
- free-text fields are normalized, bounded, and validated
- joined API responses no longer expose broad user records by default
- request correlation IDs and actor context are included in audit logs
- Arcjet rate limits are route-sensitive instead of globally uniform
- auth endpoints now sit behind the same request-screening layer as the rest of the API
- booking writes use a dedicated PostgreSQL transaction path

Important trust-boundary note:

- `upload-widget.tsx` improves UX, and the backend now revalidates Cloudinary delivery URLs and public IDs before persisting appointment-slot media references

## Local Setup

1. Start PostgreSQL locally with `docker compose up -d`
2. Copy `medhub-backend/.env.example` to `medhub-backend/.env`
3. Copy `medhub-frontend/.env.example` to `medhub-frontend/.env`
4. Install dependencies with `pnpm install` in each app directory
5. Run backend migrations and optional seeded demo data:
   `cd medhub-backend && pnpm db:migrate && pnpm db:reset:demo`

The included Docker setup provisions:

- database: `medhub`
- username: `medhub`
- password: `password`

Operational endpoints:

- backend health check: `GET /api/health`

## Scheduling Integrity

Booking is the most sensitive workflow in the system.

- booking writes use a dedicated PostgreSQL path in `medhub-backend/src/services/bookings.ts`
- the transaction locks the target appointment slot row
- the service rechecks duplicate bookings and occupancy inside the transaction
- serialization conflicts are retried before surfacing a safe client error

This is a meaningful step toward realistic scheduling safety, even though the current domain model is still an MVP abstraction rather than a full hospital appointment engine.

## Demo Flows To Showcase

### 1. Admin / Staff Setup Flow

1. Log in as admin
2. Create a department
3. Create a medical service
4. Create an appointment slot with service, practitioner, capacity, and schedule
5. Show that the dashboard updates with operational inventory

### 2. Patient Booking Flow

1. Register as patient
2. Browse appointment slots
3. Book a slot directly or join via portal code
4. Open booking confirmation
5. Show encounter lifecycle, timeline, billing estimate, and treatment summary

### 3. Doctor Operations Flow

1. Log in as doctor
2. Open the practitioner dashboard
3. Review recurring availability
4. Review appointment inventory and patient queue
5. Show that the doctor view is different from patient/admin views

### 4. Safety / UX Flow

1. Show restricted signup behavior for `admin`
2. Trigger empty states or dependency-loading states in booking/slot creation flows
3. Show that clinical status labels and guided messaging are domain-aware

## Demo Accounts

For local showcase sessions, `pnpm db:reset:demo` provisions sample `admin`,
`doctor`, and `patient` accounts backed by clearly fake `@medhub.demo` emails.
These accounts are intended only for local demos and portfolio walkthroughs.

If you need deterministic local passwords for a walkthrough, provide
`MEDHUB_DEMO_ADMIN_PASSWORD`, `MEDHUB_DEMO_DOCTOR_PASSWORD`, and
`MEDHUB_DEMO_PATIENT_PASSWORD` before running the seed script.

## Suggested Screenshots

Add these to strengthen the portfolio presentation:

1. Admin dashboard showing staffing, service coverage, and slot inventory
2. Doctor dashboard showing recurring availability and encounter queue
3. Patient booking confirmation showing lifecycle, billing stub, and timeline
4. Appointment slot creation form with guided clinical sections
5. Empty/error state example showing professional fallback behavior

Create a `screenshots/` folder and name them clearly, for example:

- `screenshots/admin-dashboard.png`
- `screenshots/doctor-operations.png`
- `screenshots/patient-confirmation.png`
- `screenshots/slot-creation-form.png`
- `screenshots/error-empty-states.png`

## Production Evolution Tradeoffs

This repo is intentionally honest about where it is today.

What is strong now:

- modern stack choice
- full-stack integration
- healthcare-specific adaptation rather than a toy app
- structured service, auth, validation, and audit layers
- visible attention to security, validation, and RBAC

What is still MVP-shaped:

- `appointment_slots` still carries too much conceptual weight
- `bookings` is still a reservation-first model rather than a full encounter record
- testing is much stronger than before, but still thinner than a real SaaS product
- some workflows still show their CRUD origins despite the domain polish
- deployment and infra posture are not yet documented as a production rollout plan

How to explain that well:

- current MVP model: scheduling inventory, booking workflow, role-aware dashboards, audit and validation hardening
- production evolution: richer encounter lifecycle, practitioner schedule model, billing module, medical records, deployment automation, and broader browser/E2E coverage

## Local Commands

Backend:

```bash
cd medhub-backend
pnpm build
pnpm test
```

Frontend:

```bash
cd medhub-frontend
pnpm build
pnpm test
```

## Portfolio Positioning Copy

Use language close to this in GitHub, LinkedIn, or your portfolio:

> Re-architected a generic CRUD product into MedHub, a healthcare operations platform with typed full-stack workflows, RBAC-aware scheduling, transactional booking safety, audit logging, and healthcare-oriented UX patterns.

## Repo Walkthrough

- `medhub-backend/src/routes`
  - HTTP transport adapters
- `medhub-backend/src/services`
  - booking, appointment slot, department, user, and medical-service domain logic
- `medhub-backend/src/lib`
  - RBAC, audit, validation, response helpers, field policies, and status rules
- `medhub-backend/src/db/schema`
  - auth/session tables and clinical domain tables
- `medhub-frontend/src/pages`
  - dashboards and role-facing workflows
- `medhub-frontend/src/providers`
  - auth and API integration boundaries
- `medhub-frontend/src/lib`
  - validation, clinical presentation logic, and resource mapping
