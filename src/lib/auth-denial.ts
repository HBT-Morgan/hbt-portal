import { createMiddleware } from "@tanstack/react-start";

/** Keep missing credentials and failed role checks explicit at the HTTP boundary. */
export const authDenial = createMiddleware({ type: "function" }).server(async ({ next }) => {
  try { return await next(); }
  catch (error) {
    if (error instanceof Error && /Unauthorized|Forbidden/.test(error.message)) {
      const { setResponseStatus } = await import("@tanstack/react-start/server");
      setResponseStatus(403);
    }
    throw error;
  }
});