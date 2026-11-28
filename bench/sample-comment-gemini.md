<!-- enableedge-pr-triage -->
### Test failure triage: 12 failing tests

🐞 Real bug **3** · 🧪 Test code **4** · 🌩️ Environment **3** · 🎲 Flaky **2**

| Verdict | Test | Likely cause |
|---|---|---|
| 🐞 Real bug | deleting a todo removes it | Fetching todo #2 via 'GET /api/todos/2' returned status 200 instead of 404 after a DELETE request was made. |
| 🐞 Real bug | filters completed todos | Querying 'GET /api/todos?completed=true' returned all 3 items instead of filtering to the 1 completed item. |
| 🐞 Real bug | adds a todo with the title the user typed | The application rendered the todo title in lowercase as "buy milk" instead of preserving the expected user input "Buy Milk". |
| 🧪 Test code | returns a todo with a display title | The test calls 'formatTitle(todo)' on line 25, but 'formatTitle' is not defined or imported. |
| 🧪 Test code | shows the seeded todos on first load | The test asserts a count of 4 todo items on line 11, but the API seed state only provides 3 items. |
| 🧪 Test code | can type into the new todo field | The test uses an invalid test ID selector `todo-inputt` with a typo on line 28. |
| 🧪 Test code | completes a todo from the list | The test uses generic selector `locator('.todo-checkbox')` which matches 3 elements, causing a Playwright strict mode violation. |
| 🌩️ Environment | notifies the email service when a todo is created | DNS lookup failed with 'getaddrinfo ENOTFOUND notify-service.internal.example' when attempting to POST to the notify service. |
| 🌩️ Environment | generates the monthly report | The backend returned 503 because the reporting database at '10.0.0.5:5432' refused connection. |
| 🌩️ Environment | loads the partner dashboard | Page navigation to 'http://10.255.255.1/dashboard' timed out because the host was unreachable. |
| 🎲 Flaky | reports live stats | The GET request to '/api/stats' timed out after 2000ms on attempt #0 but passed on retry in 13ms. |
| 🎲 Flaky | shows the new total right after adding a todo | The test performs a non-retrying read `page.getByTestId('todo-count').textContent()` immediately after an action, racing against async UI rendering. |

<details><summary>Details and suggested fixes</summary>

#### 🐞 Real bug: deleting a todo removes it
`todos-api.spec.js:8`

**Cause:** Fetching todo #2 via 'GET /api/todos/2' returned status 200 instead of 404 after a DELETE request was made.

**Fix:** Update the DELETE /api/todos/:id backend handler to properly delete the todo item.

Attempts: failed → failed → failed

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 404
Received: 200
```

#### 🐞 Real bug: filters completed todos
`todos-api.spec.js:15`

**Cause:** Querying 'GET /api/todos?completed=true' returned all 3 items instead of filtering to the 1 completed item.

**Fix:** Update the GET /api/todos backend endpoint to filter items based on the 'completed' query parameter.

Attempts: failed → failed → failed

```
Error: expect(received).toHaveLength(expected)

Expected length: 1
Received length: 3
Received array:  [{"completed": false, "createdAt": "2026-11-27T16:10:16.068Z", "id": 1, "title": "Learn Playwright"}, {"completed": false, "createdAt": "2026-11-27T16:10:16.068Z", "id": 2, "title": "Write API tests"}, {"completed": true, "createdAt": "2026-11-27T16:10:16.068Z", "id": 3, "title": "Master automation"}]
```

#### 🐞 Real bug: adds a todo with the title the user typed
`todos-ui.spec.js:14`

**Cause:** The application rendered the todo title in lowercase as "buy milk" instead of preserving the expected user input "Buy Milk".

**Fix:** Fix the application logic handling todo creation so it does not transform the title to lower case.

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

**Cause:** The test calls 'formatTitle(todo)' on line 25, but 'formatTitle' is not defined or imported.

**Fix:** Import or define 'formatTitle' in 'todos-api.spec.js'.

Attempts: failed → failed → failed

```
ReferenceError: formatTitle is not defined
```
<sub>Evidence: Runtime error thrown inside test code (todos-api.spec.js)</sub>

#### 🧪 Test code: shows the seeded todos on first load
`todos-ui.spec.js:10`

**Cause:** The test asserts a count of 4 todo items on line 11, but the API seed state only provides 3 items.

**Fix:** Update line 11 of 'todos-ui.spec.js' to expect 3 todo items instead of 4.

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

#### 🧪 Test code: can type into the new todo field
`todos-ui.spec.js:27`

**Cause:** The test uses an invalid test ID selector `todo-inputt` with a typo on line 28.

**Fix:** Change `page.getByTestId('todo-inputt')` to `page.getByTestId('todo-input')`.

Attempts: failed → failed → failed

```
TimeoutError: locator.fill: Timeout 4000ms exceeded.
Call log:
  - waiting for getByTestId('todo-inputt')
```

#### 🧪 Test code: completes a todo from the list
`todos-ui.spec.js:32`

**Cause:** The test uses generic selector `locator('.todo-checkbox')` which matches 3 elements, causing a Playwright strict mode violation.

**Fix:** Use a unique selector such as `page.getByTestId('todo-checkbox-1')` or `page.locator('.todo-checkbox').first()`.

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

**Cause:** DNS lookup failed with 'getaddrinfo ENOTFOUND notify-service.internal.example' when attempting to POST to the notify service.

**Fix:** Ensure the notify service host is resolvable in the CI environment or override NOTIFY_URL with a valid address.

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

**Cause:** The backend returned 503 because the reporting database at '10.0.0.5:5432' refused connection.

**Fix:** Start the reporting database service or check network access to 10.0.0.5:5432.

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

**Cause:** Page navigation to 'http://10.255.255.1/dashboard' timed out because the host was unreachable.

**Fix:** Ensure the partner service host is online and accessible, or mock the navigation request.

Attempts: failed → failed → failed

```
TimeoutError: page.goto: Timeout 8000ms exceeded.
Call log:
  - navigating to "http://10.255.255.1/dashboard", waiting until "load"
```
<sub>Evidence: Page load timed out</sub>

#### 🎲 Flaky: reports live stats
`todos-api.spec.js:28`

**Cause:** The GET request to '/api/stats' timed out after 2000ms on attempt #0 but passed on retry in 13ms.

**Fix:** Increase the custom 2000ms request timeout in line 29 of 'todos-api.spec.js'.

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

**Cause:** The test performs a non-retrying read `page.getByTestId('todo-count').textContent()` immediately after an action, racing against async UI rendering.

**Fix:** Replace the manual `textContent()` read and `expect().toBe()` with `await expect(page.getByTestId('todo-count')).toHaveText('4');`.

Attempts: failed → failed → failed

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: "4"
Received: "3"
```
<sub>Evidence: Test reads a value once (no auto-retry) and then asserts on it, which races with async rendering</sub>

</details>

<sub>Enable Edge PR Triage · gemini/gemini-3.5-flash · Wrong verdict? Reply with what it really was.</sub>
