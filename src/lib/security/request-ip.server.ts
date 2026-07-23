import { RequestIdentityError, resolveClientIp } from "./request-identity";

export async function resolveServerRequestIp(
  request: Pick<Request, "headers">,
  environment: "development" | "test" | "production",
) {
  const trustedHeader =
    environment === "production"
      ? request.headers.get("x-vercel-forwarded-for")
      : request.headers.get("x-forwarded-for");

  try {
    return await resolveClientIp(trustedHeader);
  } catch (error) {
    if (error instanceof RequestIdentityError) {
      throw error;
    }
    throw new RequestIdentityError("invalid_client_ip");
  }
}
