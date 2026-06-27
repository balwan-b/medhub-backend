import AgentAPI from "apminsight";
AgentAPI.config();

import express from "express";
import cors from "cors";
import helmet from "helmet";
import fs from "fs";
import swaggerUi from "swagger-ui-express";

import appointmentSlotsRouter from "./routes/appointment-slots";
import bookingsRouter from "./routes/bookings";
import departmentsRouter from "./routes/departments";
import medicalServicesRouter from "./routes/medical-services";
import statsRouter from "./routes/stats";
import usersRouter from "./routes/users";
import securityMiddleware from "./middleware/security";
import {
  attachAuthenticatedUser,
  attachRequestId,
  blockPrivilegedSelfSignup,
} from "./middleware/request-context";

import { toNodeHandler } from "better-auth/node";
import { auth } from "./lib/auth";
import { AppError, buildClientErrorResponse } from "./lib/http";
import { auditError } from "./lib/audit";

const app = express();
const PORT = 8000;

if (!process.env.FRONTEND_URL)
  throw new Error("FRONTEND_URL is not set in .env file");

app.use(
  cors({
    origin: process.env.FRONTEND_URL,
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true,
  }),
);

app.use(express.json());
app.use(attachRequestId);
app.use(attachAuthenticatedUser);
// Basic security headers
app.use(helmet());

app.use(securityMiddleware);

// Serve minimal OpenAPI docs in development
try {
  const openapiPath = new URL("../openapi.json", import.meta.url);
  const openapiSpec = JSON.parse(fs.readFileSync(openapiPath, "utf-8"));
  app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openapiSpec));
} catch (e) {
  // ignore if docs not present in some environments
}

app.use("/api/auth/sign-up/email", blockPrivilegedSelfSignup);

app.all("/api/auth/*splat", toNodeHandler(auth));

app.use("/api/appointment-slots", appointmentSlotsRouter);
app.use("/api/bookings", bookingsRouter);
app.use("/api/departments", departmentsRouter);
app.use("/api/medical-services", medicalServicesRouter);
app.use("/api/stats", statsRouter);
app.use("/api/users", usersRouter);

app.get("/", (req, res) => {
  res.send("Hello, welcome to the MedHub API!");
});

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    data: {
      status: "ok",
    },
  });
});

app.use(
  (
    err: unknown,
    req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    const normalizedError =
      err instanceof AppError
        ? err
        : new AppError(
            500,
            "INTERNAL_ERROR",
            "An unexpected clinical system error occurred.",
          );

    auditError(req, "UNHANDLED_REQUEST_FAILURE", err, "express", {
      normalizedCode: normalizedError.code,
    });

    const response = buildClientErrorResponse(normalizedError);
    res.status(response.statusCode).json(response.body);
  },
);

app.listen(PORT, () => {
  console.log(`Server is running at http://localhost:${PORT}`);
});
