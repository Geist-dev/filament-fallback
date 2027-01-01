# Contributing

Run `npm ci --ignore-scripts` and `npm test` on Node 20 or later.
Report reproducible issues with small, original or sanitized scenarios; never
include real user data, private job names or credentials. Include expected and
observed assignments and indicate whether a search was bounded.
For algorithm changes add independent oracle cases covering feasibility,
witness validity and lower/upper bounds. For UI changes test a narrow viewport,
keyboard, invalid input and JSON roundtrip. Do not generate printer commands.
