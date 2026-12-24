import {test, expect} from "./fixtures/executions.fixture"
import {shared} from "./fixtures/shared"
import {FLOW_TAB, FilesEditor} from "./namespace-files/namespace-files.helpers"
import type {FlowsApi, StoredFlow} from "./api/flows.api"
import type {ExecutionsApi} from "./api/executions.api"
import type {APIResponse, Locator} from "@playwright/test"
import fs from "fs"
import {fileURLToPath} from "url"
import path from "path"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const versionedFlowYaml = fs.readFileSync(path.resolve(__dirname, "./fixtures/flows/versioned.yaml"), "utf-8")
const versionedFlowId = "my-versioned-flow-1"
const taskId = "log_version_task"

// Each version has its own description and its own logged message, so a content or an execution tells which version it comes from.
const FIRST = "First version"
const RESTORED = "Second version"
const INTERMEDIATE = "Third version"
const REPLACED = "Fourth version"

// Neither the oldest version nor the one just before the current one.
const RESTORED_REVISION = 2
const VERSIONS_BEFORE_RESTORE = [
    {revision: 1, version: FIRST},
    {revision: RESTORED_REVISION, version: RESTORED},
    {revision: 3, version: INTERMEDIATE},
    {revision: 4, version: REPLACED},
]
const NEW_REVISION = 5

const sourceOf = (flowId: string, version: string) =>
    versionedFlowYaml.replace(versionedFlowId, flowId).replaceAll(FIRST, version)

const expectVersionShown = async (content: Locator, version: string) => {
    await expect(content).toContainText(`description: "Purpose of ${version}"`)
    await expect(content).toContainText(`message: "${version}: {{ inputs.INPUT_A }}"`)
}

// The reads below never throw on a refusal, so a missing flow, version or execution fails on a check that shows its HTTP status.
const bodyOf = async (response: APIResponse) => response.ok() ? response.json() : undefined

const expectOk = async (response: APIResponse, what: string) => {
    expect(response.status(), `HTTP status of ${what}`).toBe(200)
    return response.json()
}

const expectVersionReadableViaApi = async (flowsApi: FlowsApi, flowId: string, revision: number, version: string) => {
    const stored = await expectOk(await flowsApi.requestFlowRevisionViaApi(shared.namespace, flowId, revision), `reading revision ${revision}`)

    expect(stored.source).toBe(sourceOf(flowId, version))
}

const startExecutionViaApi = async (executionsApi: ExecutionsApi): Promise<string> =>
    (await expectOk(await executionsApi.requestExecutionViaApi(), "starting an execution")).id

const expectExecutionSucceeded = async (executionsApi: ExecutionsApi, executionId: string) => {
    await expect.poll(
        async () => (await executionsApi.requestStoredExecutionViaApi(executionId)).status(),
        {message: `HTTP status of reading execution ${executionId}: it exists on the server`},
    ).toBe(200)
    await expect.poll(async () => (await bodyOf(await executionsApi.requestStoredExecutionViaApi(executionId)))?.state.current).toBe("SUCCESS")
}

const expectLogged = async (executionsApi: ExecutionsApi, executionId: string, message: string) => {
    await expect.poll(
        async () => (await executionsApi.requestLogsViaApi(executionId)).status(),
        {message: `HTTP status of reading the logs of execution ${executionId}`},
    ).toBe(200)
    await expect.poll(async () => (await bodyOf(await executionsApi.requestLogsViaApi(executionId)))
        ?.filter((log: {taskId?: string}) => log.taskId === taskId)
        .map((log: {message: string}) => log.message)).toEqual([message])
}

test.describe("Restore an earlier version of a flow", () => {
    // The fixture creates version 1 from this file and runs it once.
    test.use({flow: {fileName: "versioned.yaml", flowId: versionedFlowId}})

    test.beforeEach(async ({executionsApi, flowsApi}) => {
        for (const version of [RESTORED, INTERMEDIATE, REPLACED]) {
            await expectOk(await flowsApi.requestFlowUpdateViaApi(shared.namespace, executionsApi.flowId, sourceOf(executionsApi.flowId, version)), `saving ${version}`)
        }
    })

    // Executions started from the UI are unknown to the fixture until they are looked up here, even after a failure.
    test.afterEach(async ({executionsApi}) => {
        await executionsApi.trackExecutionsOfFlowViaApi()
    })

    test("When I restore an earlier version of a flow, the flow takes back exactly the content of that version, the versions before stay readable, and the next execution uses the restored content", { tag: ["@journey-revenir-a-une-version-precedente-d-un-flow"] }, async ({executionsApi, flowsApi, flowsPage, flowPage, executionPage}) => {
        const flowId = executionsApi.flowId
        const editor = new FilesEditor(flowPage.page)
        const editorSource = editor.contentPanel(FLOW_TAB).getByTestId("monaco-editor-hidden-synced-textarea")

        await test.step("Before the restore, the flow holds and runs the version to replace", async () => {
            const current = await expectOk(await flowsApi.requestFlowViaApi(shared.namespace, flowId), "reading the flow")
            expect(current.source).toBe(sourceOf(flowId, REPLACED))

            const executionId = await startExecutionViaApi(executionsApi)
            await expectLogged(executionsApi, executionId, `${REPLACED}: test`)
        })

        await test.step("Pick version 2 in the Revisions tab", async () => {
            await flowsPage.gotoFilteredOn(flowId)
            await flowsPage.openFlow(flowId)
            await flowPage.openRevisions()
            await expectVersionShown(flowPage.comparedRevisionContent, REPLACED)
            await flowPage.selectRevision(RESTORED_REVISION)

            await expectVersionShown(flowPage.selectedRevisionContent, RESTORED)
        })

        await test.step("Restore it", async () => {
            await flowPage.restoreSelectedRevision(shared.namespace, flowId, RESTORED_REVISION)
        })

        await test.step("The flow holds exactly the content of version 2, as a new current version", async () => {
            await expect.poll(
                async () => (await flowsApi.requestFlowViaApi(shared.namespace, flowId)).status(),
                {message: "HTTP status of reading the flow"},
            ).toBe(200)
            await expect.poll(async () => (await bodyOf(await flowsApi.requestFlowViaApi(shared.namespace, flowId)))?.source).toBe(sourceOf(flowId, RESTORED))
            await expect(flowPage.comparedRevision).toContainText(`Revision ${NEW_REVISION} (current)`)
            await expectVersionShown(flowPage.comparedRevisionContent, RESTORED)
        })

        await test.step("Its editor shows the restored content without a reload", async () => {
            await flowPage.openEditor()

            await expectVersionShown(editor.editor(FLOW_TAB), RESTORED)
            await expect(editorSource).toHaveValue(sourceOf(flowId, RESTORED))
        })

        await test.step("Its editor still shows it after a reload", async () => {
            await flowPage.page.reload()

            await expectVersionShown(editor.editor(FLOW_TAB), RESTORED)
            await expect(editorSource).toHaveValue(sourceOf(flowId, RESTORED))
        })

        await test.step("The versions before the restore stay readable", async () => {
            await flowPage.openRevisions()

            for (const {revision, version} of VERSIONS_BEFORE_RESTORE) {
                await flowPage.selectRevision(revision)
                await expectVersionShown(flowPage.selectedRevisionContent, version)
                await expectVersionReadableViaApi(flowsApi, flowId, revision, version)
            }
        })

        await test.step("The next execution, started from its page, uses the restored content", async () => {
            await flowPage.openExecuteDialog()
            const executionId = await flowPage.executeWithInputAndExpectItsPage("after-restore")

            await expectExecutionSucceeded(executionsApi, executionId)
            await expectLogged(executionsApi, executionId, `${RESTORED}: after-restore`)
            await executionPage.openLogs()
            await expect(executionPage.logMessages).toHaveText([`${RESTORED}: after-restore`])
        })
    })

    test("By the API, when I restore an earlier version of a flow, the flow takes back exactly the content of that version, the versions before stay readable, and the next execution uses the restored content", { tag: ["@journey-revenir-a-une-version-precedente-d-un-flow"] }, async ({executionsApi, flowsApi}) => {
        const flowId = executionsApi.flowId

        await test.step("Before the restore, the flow holds and runs the version to replace", async () => {
            const current = await expectOk(await flowsApi.requestFlowViaApi(shared.namespace, flowId), "reading the flow")
            expect(current.source).toBe(sourceOf(flowId, REPLACED))

            const executionId = await startExecutionViaApi(executionsApi)
            await expectLogged(executionsApi, executionId, `${REPLACED}: test`)
        })

        // There is no restore endpoint: like the Restore button, read the version and save its content again.
        await test.step("Restore version 2", async () => {
            const {source} = await expectOk(
                await flowsApi.requestFlowRevisionViaApi(shared.namespace, flowId, RESTORED_REVISION),
                `reading revision ${RESTORED_REVISION}`,
            )
            await expectOk(await flowsApi.requestFlowUpdateViaApi(shared.namespace, flowId, source), "saving the restored content")
        })

        await test.step("The flow holds exactly the content of version 2, as a new current version", async () => {
            const restored = await expectOk(await flowsApi.requestFlowViaApi(shared.namespace, flowId), "reading the flow")

            expect(restored.source).toBe(sourceOf(flowId, RESTORED))
            expect(restored.revision).toBe(NEW_REVISION)
        })

        await test.step("The versions before the restore stay readable", async () => {
            const versions = [...VERSIONS_BEFORE_RESTORE, {revision: NEW_REVISION, version: RESTORED}]
            const revisions: StoredFlow[] = await expectOk(await flowsApi.requestFlowRevisionsViaApi(shared.namespace, flowId), "listing the versions")

            expect(revisions.map(({revision, source}) => ({revision, source})))
                .toEqual(versions.map(({revision, version}) => ({revision, source: sourceOf(flowId, version)})))
            for (const {revision, version} of versions) {
                await expectVersionReadableViaApi(flowsApi, flowId, revision, version)
            }
        })

        await test.step("The next execution uses the restored content", async () => {
            const executionId = await startExecutionViaApi(executionsApi)

            await expectExecutionSucceeded(executionsApi, executionId)
            await expectLogged(executionsApi, executionId, `${RESTORED}: test`)
        })
    })
})
