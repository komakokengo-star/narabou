import { isPrivateHookKey } from "./security-rules";

export function isInternalHookAuthorized(request: Request) {
  return isPrivateHookKey(request.headers.get("apikey"), process.env["SUPABASE_SERVICE_ROLE_KEY"]);
}