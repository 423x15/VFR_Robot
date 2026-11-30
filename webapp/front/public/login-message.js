// Error message of the access code page (pure logic). status 0 = the server did not answer.
export function messageDepuisReponse(statut, corps) {
  if (statut === 0) return "Server unreachable: check that this device is on the same network as the bench.";
  if (statut === 429) return "Too many attempts: wait a few minutes before trying again.";
  if (statut === 401) return "Wrong code.";
  return (corps && corps.detail) || "Error " + statut;
}
