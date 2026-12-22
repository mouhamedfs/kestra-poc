import {expect, test} from "./fixtures/auth"
import type {APIRequestContext, Page} from "@playwright/test"
import {shared} from "./fixtures/shared"
import {v4 as uuidv4} from "uuid"
import fs from "fs"
import {fileURLToPath} from "url"
import path from "path"

// The repo doesn't set `testIdAttribute`, so `data-test` is matched by hand.
const CREATE = "[data-test=\"flows-create\"]"

// Walked as a user would rather than bypassed with a query flag, so the specs keep
// covering the real entry point into the editor.
const openEditor = async (page: Page) => {
    await page.locator(CREATE).click()
    await page.waitForURL("**/flows/new")
    await expect(page.getByTestId("monaco-editor")).toBeVisible()
}

const publishFlow = async (page: Page) => {
    await page.getByRole("button", {name: "Toggle Dropdown"}).click()
    await page.locator("[data-test=\"flow-publish\"]").click()
    await expect(page.getByRole("heading", {name: "Published"})).toBeVisible()
}

const apiHeaders = () => ({
    "Accept": "application/json",
    "Authorization": `Basic ${Buffer.from(`${shared.username}:${shared.password}`).toString("base64")}`,
})

// Reads the flow back from the server (not the screen) once published: the editor URL
// carries its namespace and id, and the stored source must hold that id.
const expectPublishedFlowStored = async (page: Page, request: APIRequestContext, baseURL: string | undefined, expectedId?: string) => {
    await expect(page).toHaveURL(/\/flows\/edit\/company\.team\/[^/]+/)
    const [, namespace, id] = page.url().match(/\/flows\/edit\/([^/]+)\/([^/?#]+)/) ?? []
    expect(namespace).toBe("company.team")
    if (expectedId) {
        expect(id).toBe(expectedId)
    }
    const url = `${baseURL}/api/v1/flows/${namespace}/${id}`
    const read = () => request.get(url, {headers: apiHeaders(), params: {source: "true"}})
    await expect.poll(async () => (await read()).status()).toBe(200)
    const stored = await (await read()).json()
    expect(stored.id).toBe(id)
    expect(stored.namespace).toBe(namespace)
    expect(stored.source).toContain(`id: ${id}`)
}

// Reads the execution back from the server: it must exist and end in SUCCESS.
const expectExecutionSuccess = async (page: Page, request: APIRequestContext, baseURL: string | undefined) => {
    const executionId = page.url().match(/\/executions\/[^/]+\/[^/]+\/([A-Za-z0-9]+)/)?.[1]
    const url = `${baseURL}/api/v1/executions/${executionId}`
    const read = () => request.get(url, {headers: apiHeaders()})
    await expect.poll(async () => (await read()).status()).toBe(200)
    await expect.poll(async () => (await (await read()).json()).state?.current).toBe("SUCCESS")
}

const taskRow =(page: Page, taskId: string) =>
    page.locator(".task-name").getByText(taskId, {exact: true})

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const helloFlowYaml = fs.readFileSync(
    path.resolve(__dirname, "./fixtures/flows/hello.yaml"),
    "utf-8",
)
const helloFlowId = "my-hello-flow-1"

test.describe("Flow Page", () => {

    let testUUID = ""

    // Both tests create and run real flows against the single shared Kestra instance, so
    // keep them in one worker. `default` rather than `serial`: `serial` would skip the
    // remaining tests after a failure and hide a second regression.
    test.describe.configure({mode: "default"})

    test.beforeEach(() => {
        testUUID = uuidv4().replace(/-/g, "_")
    })

    test("should create and execute the example Flow", { tag: ["@journey-publier-un-flow-et-l-executer-avec-un-parametre"] }, async ({page, request, baseURL}) => {
        await page.goto("/ui/flows")

        await test.step("create the example Flow", async () => {
            await page.waitForURL("**/flows")

            await openEditor(page)

            await publishFlow(page)
            await expectPublishedFlowStored(page, request, baseURL)
            await page.getByRole("tab", {name: "Overview"}).click()
        })

        await test.step("execute the flow", async () => {

            await page.getByRole("button", {name: "Execute"}).first().click()

            await page.getByRole("dialog").getByRole("button", {name: "Execute"}).click()

            await expect(page).toHaveURL(/\/executions\/company\.team\/[^/]+\/[A-Za-z0-9]+/)
            await expectExecutionSuccess(page, request, baseURL)
            await expect(page.getByText("Success", {exact: true}).first()).toBeVisible({timeout: 10000})
            await taskRow(page, "hello").click()// default task log
            await expect(page.getByText("Hello World!")).toBeVisible({timeout: 10000})
            await expect(page.locator(".log-message").filter({hasText: "Hello World!"}).first()).toBeVisible({timeout: 10000})
        })
    })

    test("should create and execute a Flow with input", { tag: ["@journey-publier-un-flow-et-l-executer-avec-un-parametre"] }, async ({page, context, request, baseURL}) => {
        await context.grantPermissions(["clipboard-read", "clipboard-write"])

        const flowId = `flowId_${testUUID}`.slice(0, 19)
        const flowYaml = helloFlowYaml.replace(helloFlowId, flowId)

        await page.goto("/ui/flows")

        await test.step("create a the flow by pasting the YAML", async () => {
            await expect(page.locator(CREATE)).toBeVisible()
            await openEditor(page)
            // Must be awaited as an assertion: the `clear({force: true})` below skips
            // actionability checks, so it would happily fire into an unmounted editor.
            await expect(page.getByTestId("monaco-editor").getByText("Hello World")).toBeVisible()

            const monacoEditor = page.getByTestId("monaco-editor-hidden-synced-textarea")
            await monacoEditor.clear({force: true})
            await expect(page.getByTestId("monaco-editor").getByText("Hello World")).not.toBeVisible()
            await monacoEditor.fill(flowYaml, {force: true})
            await monacoEditor.blur()
            await expect(page.getByTestId("monaco-editor").getByText(flowId)).toBeVisible()

            await publishFlow(page)
            await expectPublishedFlowStored(page, request, baseURL, flowId)
            await page.getByRole("tab", {name: "Overview"}).click()
            // Scoped to the topnav title, not #app: the Monaco editor (still disposing during
            // the tab switch) also contains the flowId, so a broader match is a strict-mode
            // violation, not a sign the navigation failed.
            await expect(page.locator("#topnav-title-slot").getByText(flowId)).toBeVisible()
        })

        const inputValue = "my-input_" + testUUID
        await test.step("execute the flow with INPUT_A: " + inputValue, async () => {

            await page.getByRole("button", {name: "Execute"}).first().click()

            await expect(page.getByRole("dialog").getByText("INPUT_A", {exact: true})).toBeVisible()
            await page.getByRole("dialog").getByTestId("monaco-editor").getByRole("textbox").fill(inputValue)
            await expect(page.getByRole("dialog").getByRole("button", {name: "Execute"})).toBeEnabled()
            await page.getByRole("dialog").getByRole("button", {name: "Execute"}).click()

            await expect(page).toHaveURL(new RegExp(`/executions/company\\.team/${flowId}/[A-Za-z0-9]+`))
            await expectExecutionSuccess(page, request, baseURL)
            await expect(page.getByText("Success", {exact: true}).first()).toBeVisible({timeout: 10000})
            await taskRow(page, "log_hello_task").click()
            await expect(page.getByText(inputValue)
                .first(),// TODO this is probably a hack, but at least it's fixing the test
            ).toBeVisible()
            await expect(page.locator(".log-message").filter({hasText: inputValue}).first()).toBeVisible({timeout: 10000})
        })
    })
})

