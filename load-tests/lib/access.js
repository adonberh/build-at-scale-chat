import http from "k6/http";
import { check, fail } from "k6";

let accessCookie = "";

export function workshopAccess() {
  if (accessCookie) return accessCookie;
  if (!__ENV.WORKSHOP_PASSWORD) fail("WORKSHOP_PASSWORD is required for authenticated load tests");
  const response = http.post(`${__ENV.BASE_URL}/api/access/session`, JSON.stringify({
    password: __ENV.WORKSHOP_PASSWORD
  }), { headers: { "Content-Type": "application/json" }, tags: { name: "workshop-access" } });
  const accepted = check(response, { "workshop access granted": (result) => result.status === 200 });
  if (!accepted) fail("Workshop access was rejected");
  const cookie = response.cookies.workshop_access?.[0];
  if (!cookie) fail("Workshop access response did not set a session cookie");
  accessCookie = `workshop_access=${cookie.value}`;
  return accessCookie;
}
