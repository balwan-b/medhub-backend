declare global {
  namespace Express {
    interface Request {
      user?: {
        role?: "admin" | "doctor" | "patient";
      };
    }
  }
}

export {};
