import {test, expect} from "./fixtures/executions.fixture"
import {shared} from "./fixtures/shared"
import {FLOW_TAB, FilesEditor} from "./namespace-files/namespace-files.helpers"
import fs from "fs"
import {fileURLToPath} from "url"
import path from "path"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const helloFlowYaml = fs.readFileSync(path.resolve(__dirname, "./fixtures/flows/hello.yaml"), "utf-8")
const helloFlowId = "my-hello-flow-1"
const taskId = "log_hello_task"

// Each version logs its own greeting, so both a content and an execution tell which version they come from.
const RESTORED = "Hello input"
const INTERMEDIATE = "Second version"
const REPLACED = "Third version"

const sourceOf = (flowId: string, greeting: string) =>
    helloFlowYaml.replace(helloFlowId, flowId).replace(RESTORED, greeting)
const messageLineOf = (greeting: string) => `message: "${greeting}: {{ inputs.INPUT_A }}"`

test.describe("Restore an earlier version of a flow", () => {
    // The fixture creates version 1 from this file and runs it once.
    test.use({flow: {fileName: "hello.yaml", flowId: helloFlowId}})

    // Two versions replace it, so the one to restore is not simply the previous one.
    test.beforeEach(async ({executionsApi, flowsApi}) => {
        await flowsApi.updateFlowViaApi(shared.namespace, executionsApi.flowId, sourceOf(executionsApi.flowId, INTERMEDIATE))
        await flowsApi.updateFlowViaApi(shared.namespace, executionsApi.flowId, sourceOf(executionsApi.flowId, REPLACED))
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
            expect((await flowsApi.getFlowViaApi(shared.namespace, flowId)).source).toBe(sourceOf(flowId, REPLACED))

            const executionId = await executionsApi.generateExecutionViaApi()
            await expect.poll(() => executionsApi.getLogMessagesViaApi(executionId, taskId)).toEqual([`${REPLACED}: test`])
        })

        await test.step("Pick version 1 in the Revisions tab", async () => {
            await flowsPage.gotoFilteredOn(flowId)
            await flowsPage.openFlow(flowId)
            await flowPage.openRevisions()
            await expect(flowPage.comparedRevisionContent).toContainText(messageLineOf(REPLACED))
            await flowPage.selectRevision(1)

            await expect(flowPage.selectedRevisionContent).toContainText(messageLineOf(RESTORED))
        })

        await test.step("Restore it", async () => {
            await flowPage.restoreSelectedRevision()
        })

        await test.step("The flow holds exactly the content of version 1, as a new current version", async () => {
            await expect.poll(async () => (await flowsApi.getFlowViaApi(shared.namespace, flowId)).source).toBe(sourceOf(flowId, RESTORED))
            await expect(flowPage.comparedRevision).toContainText("Revision 4 (current)")
            await expect(flowPage.comparedRevisionContent).toContainText(messageLineOf(RESTORED))
        })

        await test.step("Its editor shows the restored content without a reload", async () => {
            await flowPage.openEditor()

            await editor.expectContent(FLOW_TAB, messageLineOf(RESTORED))
            await expect(editorSource).toHaveValue(sourceOf(flowId, RESTORED))
        })

        await test.step("Its editor still shows it after a reload", async () => {
            await flowPage.page.reload()

            await editor.expectContent(FLOW_TAB, messageLineOf(RESTORED))
            await expect(editorSource).toHaveValue(sourceOf(flowId, RESTORED))
        })

        await test.step("The versions before the restore stay readable", async () => {
            await flowPage.openRevisions()

            for (const [index, greeting] of [RESTORED, INTERMEDIATE, REPLACED].entries()) {
                await flowPage.selectRevision(index + 1)
                await expect(flowPage.selectedRevisionContent).toContainText(messageLineOf(greeting))
                expect((await flowsApi.getFlowRevisionViaApi(shared.namespace, flowId, index + 1)).source).toBe(sourceOf(flowId, greeting))
            }
        })

        await test.step("The next execution, started from its page, uses the restored content", async () => {
            await flowPage.openExecuteDialog()
            const executionId = await flowPage.executeWithInput("after-restore")

            await expect.poll(async () => (await executionsApi.getExecutionViaApi(executionId)).state.current).toBe("SUCCESS")
            await expect.poll(() => executionsApi.getLogMessagesViaApi(executionId, taskId)).toEqual([`${RESTORED}: after-restore`])
            await executionPage.openLogs()
            await expect(executionPage.logMessages).toHaveText([`${RESTORED}: after-restore`])
        })
    })

    test("By the API, when I restore an earlier version of a flow, the flow takes back exactly the content of that version, the versions before stay readable, and the next execution uses the restored content", { tag: ["@journey-revenir-a-une-version-precedente-d-un-flow"] }, async ({executionsApi, flowsApi}) => {
        const flowId = executionsApi.flowId

        await test.step("Before the restore, the flow holds and runs the version to replace", async () => {
            expect((await flowsApi.getFlowViaApi(shared.namespace, flowId)).source).toBe(sourceOf(flowId, REPLACED))

            const executionId = await executionsApi.generateExecutionViaApi()
            await expect.poll(() => executionsApi.getLogMessagesViaApi(executionId, taskId)).toEqual([`${REPLACED}: test`])
        })

        // There is no restore endpoint: like the Restore button, read the version and save its content again.
        await test.step("Restore version 1", async () => {
            const {source} = await flowsApi.getFlowRevisionViaApi(shared.namespace, flowId, 1)
            await flowsApi.updateFlowViaApi(shared.namespace, flowId, source)
        })

        await test.step("The flow holds exactly the content of version 1, as a new current version", async () => {
            const restored = await flowsApi.getFlowViaApi(shared.namespace, flowId)

            expect(restored.source).toBe(sourceOf(flowId, RESTORED))
            expect(restored.revision).toBe(4)
        })

        await test.step("The versions before the restore stay readable", async () => {
            const revisions = await flowsApi.listFlowRevisionsViaApi(shared.namespace, flowId)

            expect(revisions.map(({revision, source}) => ({revision, source}))).toEqual([
                {revision: 1, source: sourceOf(flowId, RESTORED)},
                {revision: 2, source: sourceOf(flowId, INTERMEDIATE)},
                {revision: 3, source: sourceOf(flowId, REPLACED)},
                {revision: 4, source: sourceOf(flowId, RESTORED)},
            ])
            for (const {revision, source} of revisions) {
                expect((await flowsApi.getFlowRevisionViaApi(shared.namespace, flowId, revision)).source).toBe(source)
            }
        })

        await test.step("The next execution uses the restored content", async () => {
            const executionId = await executionsApi.generateExecutionViaApi()

            await expect.poll(async () => (await executionsApi.getExecutionViaApi(executionId)).state.current).toBe("SUCCESS")
            await expect.poll(() => executionsApi.getLogMessagesViaApi(executionId, taskId)).toEqual([`${RESTORED}: test`])
        })
    })
})
