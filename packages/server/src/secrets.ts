import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** 256 random bits, safe to put in a header. */
export const newSecret = () => randomBytes(32).toString("base64url");

export const sameSecret = (a: string, b: string) =>
  timingSafeEqual(
    createHash("sha256").update(a).digest(),
    createHash("sha256").update(b).digest(),
  );
