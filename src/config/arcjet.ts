import arcjet, { shield, detectBot } from "@arcjet/node";

export const isArcjetEnabled =
  process.env.NODE_ENV !== "test" &&
  process.env.ARCJET_ENABLED === "true";

if (isArcjetEnabled && !process.env.ARCJET_KEY) {
  throw new Error("ARCJET_KEY env is required");
}

const aj = arcjet({
  key: process.env.ARCJET_KEY ?? "disabled-in-development",
  rules: [
    shield({ mode: "LIVE" }),
    detectBot({
      mode: "LIVE",
      allow: ["CATEGORY:SEARCH_ENGINE", "CATEGORY:PREVIEW"],
    }),
  ],
});

export default aj;
