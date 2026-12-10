# Single user per deployment

Saga has no users: no user id on any table, no accounts, no sharing. One deployment is one person's library, and privacy comes from where the app is reachable (loopback, plus a private network for the phone), not from logins. A public demo is planned as a separate deployment with seeded data, not as a tenant of the real one. If authentication arrives with hosting, it wraps every public function once (an authenticated query/mutation wrapper) and guards a single owner; it does not add multi-tenancy.

## Consequences

Making Saga multi-user later means a user id on every table and every index, and scoping every query: a rewrite of the data layer, which is why this is recorded.
