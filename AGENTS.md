## Verification Policy

- Scale verification effort according to the complexity and risk of the requested change.
- Do not create new test files unless explicitly requested.
- Prefer existing tests, static analysis, and targeted verification.
- For cosmetic or minor UI changes, skip automated testing unless functional behavior is affected.
- Do not repeatedly execute successful verification commands.
- Do not introduce additional testing frameworks or dependencies.
- If verification fails for reasons unrelated to the current change, report the issue rather than expanding the task scope.
- Do not retain temporary verification scripts or artifacts in the repository.
- Stop once the requested implementation and proportionate verification are complete.
- Treat token consumption and execution time as engineering costs.