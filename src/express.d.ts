declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      user?: {
        id?: string;
        role?: "admin" | "doctor" | "patient";
      };
    }
  }
}

export {};
