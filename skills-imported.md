The extra skill dirs (hardcoded-credential-hunt, api-noauth-hunt,
scope-aware-recon) are imported from the naevis methodology fleet
(pentest-methodology repo) and are complementary to the shipped set:
- hardcoded-credential-hunt: secrets/creds in forms/JS/API responses
- api-noauth-hunt: unauthenticated endpoint discovery
- scope-aware-recon: scope-first recon posture (matches the target gate)
Keep in sync manually with pentest-methodology when they evolve.
