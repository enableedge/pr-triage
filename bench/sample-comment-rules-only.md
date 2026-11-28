<!-- enableedge-pr-triage -->
### Test failure triage: 12 failing tests

🐞 Real bug **4** · 🧪 Test code **3** · 🌩️ Environment **3** · 🎲 Flaky **2**

| Verdict | Test | Likely cause |
|---|---|---|
| 🐞 Real bug <sub>(low)</sub> | deleting a todo removes it | Failed the same way on all 3 attempts (deterministic). |
| 🐞 Real bug <sub>(low)</sub> | filters completed todos | Failed the same way on all 3 attempts (deterministic). |
| 🐞 Real bug <sub>(low)</sub> | shows the seeded todos on first load | Failed the same way on all 3 attempts (deterministic). |
| 🐞 Real bug <sub>(low)</sub> | adds a todo with the title the user typed | Failed the same way on all 3 attempts (deterministic). |
| 🧪 Test code | returns a todo with a display title | Runtime error thrown inside test code (todos-api.spec.js). |
| 🧪 Test code <sub>(low)</sub> | can type into the new todo field | Element never appeared: broken selector, or the app no longer renders it. |
| 🧪 Test code | completes a todo from the list | Locator matched more than one element. |
| 🌩️ Environment | notifies the email service when a todo is created | Host name could not be resolved. |
| 🌩️ Environment | generates the monthly report | Connection refused: the service is not running or not reachable. |
| 🌩️ Environment <sub>(medium)</sub> | loads the partner dashboard | Page load timed out. |
| 🎲 Flaky | reports live stats | Failed 1 time(s), then passed on retry with no code change. |
| 🎲 Flaky <sub>(medium)</sub> | shows the new total right after adding a todo | Test reads a value once (no auto-retry) and then asserts on it, which races with async rendering. |

<details><summary>Details and suggested fixes</summary>

#### 🐞 Real bug: deleting a todo removes it
`todos-api.spec.js:8`

**Cause:** Failed the same way on all 3 attempts (deterministic).

**Fix:** See the error and source excerpt above.

Attempts: failed → failed → failed

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 404
Received: 200
```

#### 🐞 Real bug: filters completed todos
`todos-api.spec.js:15`

**Cause:** Failed the same way on all 3 attempts (deterministic).

**Fix:** See the error and source excerpt above.

Attempts: failed → failed → failed

```
Error: expect(received).toHaveLength(expected)

Expected length: 1
Received length: 3
Received array:  [{"completed": false, "createdAt": "2026-11-27T16:10:16.068Z", "id": 1, "title": "Learn Playwright"}, {"completed": false, "createdAt": "2026-11-27T16:10:16.068Z", "id": 2, "title": "Write API tests"}, {"completed": true, "createdAt": "2026-11-27T16:10:16.068Z", "id": 3, "title": "Master automation"}]
```

#### 🐞 Real bug: shows the seeded todos on first load
`todos-ui.spec.js:10`

**Cause:** Failed the same way on all 3 attempts (deterministic).

**Fix:** See the error and source excerpt above.

Attempts: failed → failed → failed

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  getByTestId('todo-item')
Expected: 4
Received: 3
Timeout:  3000ms

Call log:
  - Expect "toHaveCount" with timeout 3000ms
  - waiting for getByTestId('todo-item')
    7 × locator resolved to 3 elements
      - unexpected value "3"
```

#### 🐞 Real bug: adds a todo with the title the user typed
`todos-ui.spec.js:14`

**Cause:** Failed the same way on all 3 attempts (deterministic).

**Fix:** See the error and source excerpt above.

Attempts: failed → failed → failed

```
Error: expect(locator).toHaveText(expected) failed

Locator:  getByTestId('todo-title-4')
Expected: "Buy Milk"
Received: "buy milk"
Timeout:  3000ms

Call log:
  - Expect "toHaveText" with timeout 3000ms
  - waiting for getByTestId('todo-title-4')
    5 × locator resolved to <span class="todo-title" data-testid="todo-title-4">buy milk</span>
      - unexpected value "buy milk"
```

#### 🧪 Test code: returns a todo with a display title
`todos-api.spec.js:21`

**Cause:** Runtime error thrown inside test code (todos-api.spec.js).

**Fix:** Fix the error in the test code at the reported line.

Attempts: failed → failed → failed

```
ReferenceError: formatTitle is not defined
```
<sub>Evidence: Runtime error thrown inside test code (todos-api.spec.js)</sub>

#### 🧪 Test code: can type into the new todo field
`todos-ui.spec.js:27`

**Cause:** Element never appeared: broken selector, or the app no longer renders it.

**Fix:** See the error and source excerpt above.

Attempts: failed → failed → failed

```
TimeoutError: locator.fill: Timeout 4000ms exceeded.
Call log:
  - waiting for getByTestId('todo-inputt')
```

#### 🧪 Test code: completes a todo from the list
`todos-ui.spec.js:32`

**Cause:** Locator matched more than one element.

**Fix:** Make the locator unique (filter by text/test id, or use .first() only if any match is acceptable).

Attempts: failed → failed → failed

```
Error: locator.check: Error: strict mode violation: locator('.todo-checkbox') resolved to 3 elements:
    1) <input type="checkbox" class="todo-checkbox" onchange="toggleTodo(1)" data-testid="todo-checkbox-1"/> aka getByTestId('todo-checkbox-1')
    2) <input type="checkbox" class="todo-checkbox" onchange="toggleTodo(2)" data-testid="todo-checkbox-2"/> aka getByTestId('todo-checkbox-2')
    3) <input checked type="checkbox" class="todo-checkbox" onchange="toggleTodo(3)" data-testid="todo-checkbox-3"/> aka getByTestId('todo-checkbox-3')

Call log:
  - waiting for locator('.todo-checkbox')
```
<sub>Evidence: Locator matched more than one element</sub>

#### 🌩️ Environment: notifies the email service when a todo is created
`integrations.spec.js:7`

**Cause:** Host name could not be resolved.

**Fix:** Check that the target URL/service is correct and up for CI (base URL, secrets, service containers, webServer start).

Attempts: failed → failed → failed

```
Error: apiRequestContext.post: getaddrinfo ENOTFOUND notify-service.internal.example
Call log:
  - → POST http://notify-service.internal.example/hooks/todo-created
    - user-agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.7499.4 Safari/537.36
    - accept: */*
    - accept-encoding: gzip,deflate,br
    - content-type: application/json
    - content-length: 31
```
<sub>Evidence: Host name could not be resolved</sub>

#### 🌩️ Environment: generates the monthly report
`integrations.spec.js:14`

**Cause:** Connection refused: the service is not running or not reachable.

**Fix:** Check that the target URL/service is correct and up for CI (base URL, secrets, service containers, webServer start).

Attempts: failed → failed → failed

```
Error: {"error":"reporting database unavailable: connect ECONNREFUSED 10.0.0.5:5432"}

expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 503
```
<sub>Evidence: Connection refused: the service is not running or not reachable; An upstream service answered 502/503/504</sub>

#### 🌩️ Environment: loads the partner dashboard
`integrations.spec.js:19`

**Cause:** Page load timed out.

**Fix:** See the error and source excerpt above.

Attempts: failed → failed → failed

```
TimeoutError: page.goto: Timeout 8000ms exceeded.
Call log:
  - navigating to "http://10.255.255.1/dashboard", waiting until "load"
```
<sub>Evidence: Page load timed out</sub>

#### 🎲 Flaky: reports live stats
`todos-api.spec.js:28`

**Cause:** Failed 1 time(s), then passed on retry with no code change.

**Fix:** Find the timing or shared-state dependency; replace fixed waits and non-retrying reads with web-first assertions.

Attempts: failed → passed

```
TimeoutError: apiRequestContext.get: Timeout 2000ms exceeded.
Call log:
  - → GET http://localhost:3100/api/stats
    - user-agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.7499.4 Safari/537.36
    - accept: */*
    - accept-encoding: gzip,deflate,br
```
<sub>Evidence: Failed 1 time(s), then passed on retry with no code change; HTTP request timed out</sub>

#### 🎲 Flaky: shows the new total right after adding a todo
`todos-ui.spec.js:20`

**Cause:** Test reads a value once (no auto-retry) and then asserts on it, which races with async rendering.

**Fix:** See the error and source excerpt above.

Attempts: failed → failed → failed

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: "4"
Received: "3"
```
<sub>Evidence: Test reads a value once (no auto-retry) and then asserts on it, which races with async rendering</sub>

</details>

<sub>Enable Edge PR Triage · rules only (no LLM configured) · Wrong verdict? Reply with what it really was.</sub>
