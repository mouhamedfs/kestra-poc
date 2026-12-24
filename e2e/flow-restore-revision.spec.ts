import {test, expect} from "./fixtures/executions.fixture"
import {shared} from "./fixtures/shared"
import {FLOW_TAB, FilesEditor} from "./namespace-files/namespace-files.helpers"
import type {FlowsApi, StoredFlow} from "./api/flows.api"
import type {ExecutionsApi} from "./api/executions.api"
import type {ExecutionPage} from "./pages/execution.page"
import type {FlowPage} from "./pages/flow.page"
import type {FlowsPage} from "./pages/flows.page"
import type {APIResponse, Locator} from "@playwright/test"
import fs from "fs"
import {fileURLToPath} from "url"
import path from "path"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const versionedFlowYaml = fs.readFileSync(path.resolve(__dirname, "./fixtures/flows/versioned.yaml"), "utf-8")
const versionedFlowId = "my-versioned-flow-1"

// Each version has its own description and its own logged message, so a content or an execution tells which version it comes from.
const FIRST = "First version"
const RESTORED = "Second version"
const INTERMEDIATE = "Third version"
const REPLACED = "Fourth version"

// Only the version to replace has this task, so a restore that kept it would show in the content and in the next execution.
const EXTRA_TASK = `  - id: log_extra_task
    type: io.kestra.plugin.core.log.Log
    message: "Extra task: {{ inputs.INPUT_A }}"
`

// Neither the oldest version nor the one just before the current one.
const RESTORED_REVISION = 2
const VERSIONS_BEFORE_RESTORE = [
    {revision: 1, version: FIRST},
    {revision: RESTORED_REVISION, version: RESTORED},
    {revision: 3, version: INTERMEDIATE},
    {revision: 4, version: REPLACED},
]
const NEW_REVISION = 5
const VERSIONS_AFTER_RESTORE = [...VERSIONS_BEFORE_RESTORE, {revision: NEW_REVISION, version: RESTORED}]

const sourceOf = (flowId: string, version: string) =>
    versionedFlowYaml.replace(versionedFlowId, flowId).replaceAll(FIRST, version) + (version === REPLACED ? EXTRA_TASK : "")

/** What the answer holds, or the status and the text of the refusal: a refused read fails on the check that uses it, it never throws. */
const answerOf = async <T extends object>(response: APIResponse, pick: (body: any) => T) => response.ok()
    ? {status: response.status(), ...pick(await response.json())}
    : {status: response.status(), body: await response.text()}

const expectAccepted = async (response: APIResponse, what: string) => {
    expect(await answerOf(response, () => ({})), `answer of the server to ${what}`).toEqual({status: 200})
    return response.json()
}

const readFlow = async (flowsApi: FlowsApi, flowId: string) =>
    answerOf(await flowsApi.requestFlowViaApi(shared.namespace, flowId), ({revision, source}) => ({revision, source}))

/** The lines on screen, in order: Monaco draws each one in its own element, which has no role, label or test attribute. */
const expectVersionShown = async (content: Locator, flowId: string, version: string, where: string) => {
    await expect(content.locator(".view-line"), `${where} shows the ${version}`).toHaveText(sourceOf(flowId, version).split("\n"))
}

const expectVersionsViaApi = async (flowsApi: FlowsApi, flowId: string) => {
    expect(
        await answerOf(await flowsApi.requestFlowRevisionsViaApi(shared.namespace, flowId), (stored: StoredFlow[]) => ({
            versions: stored.map(({revision, source}) => ({revision, source})),
        })),
        "versions the server lists: those before the restore and exactly one more",
    ).toEqual({
        status: 200,
        versions: VERSIONS_AFTER_RESTORE.map(({revision, version}) => ({revision, source: sourceOf(flowId, version)})),
    })

    for (const {revision, version} of VERSIONS_AFTER_RESTORE) {
        expect(
            await answerOf(await flowsApi.requestFlowRevisionViaApi(shared.namespace, flowId, revision), ({source}) => ({source})),
            `content of revision ${revision} read alone, the ${version}`,
        ).toEqual({status: 200, source: sourceOf(flowId, version)})
    }
}

const startExecutionViaApi = async (executionsApi: ExecutionsApi): Promise<string> =>
    (await expectAccepted(await executionsApi.requestExecutionViaApi(), "starting an execution")).id

/** Every message the execution logged, whatever the task, so a task that should not run cannot go unseen. */
const expectSucceededWithLogs = async (executionsApi: ExecutionsApi, executionId: string, messages: string[]) => {
    await expect.poll(
        async () => answerOf(await executionsApi.requestStoredExecutionViaApi(executionId), ({state}) => ({state: state.current})),
        {message: `execution ${executionId} exists on the server and succeeds`},
    ).toEqual({status: 200, state: "SUCCESS"})
    await expect.poll(
        async () => answerOf(await executionsApi.requestLogsViaApi(executionId), (logs: {message: string}[]) => ({
            messages: logs.map(({message}) => message).toSorted(),
        })),
        {message: `messages logged by execution ${executionId}`},
    ).toEqual({status: 200, messages: messages.toSorted()})
}

const expectReplacedVersionHeldAndRun = async (flowsApi: FlowsApi, executionsApi: ExecutionsApi) => {
    expect(await readFlow(flowsApi, executionsApi.flowId), "the flow holds the version to replace")
        .toEqual({status: 200, revision: 4, source: sourceOf(executionsApi.flowId, REPLACED)})

    await expectSucceededWithLogs(executionsApi, await startExecutionViaApi(executionsApi), [`${REPLACED}: test`, "Extra task: test"])
}

type Screen = {executionsApi: ExecutionsApi, flowsApi: FlowsApi, flowsPage: FlowsPage, flowPage: FlowPage, executionPage: ExecutionPage}

/** The whole journey on screen; only the side the version is picked and restored from changes, and so the versions that side offers. */
const restoreOnScreen = async (side: "left" | "right", offered: string[], {executionsApi, flowsApi, flowsPage, flowPage, executionPage}: Screen) => {
    const flowId = executionsApi.flowId
    const editor = new FilesEditor(flowPage.page)
    const editorSource = editor.contentPanel(FLOW_TAB).getByTestId("monaco-editor-hidden-synced-textarea")
    const pickedContent = side === "left" ? flowPage.selectedRevisionContent : flowPage.comparedRevisionContent

    await test.step("Before the restore, the flow holds and runs the version to replace", async () => {
        await expectReplacedVersionHeldAndRun(flowsApi, executionsApi)
    })

    await test.step(`Pick version 2 on the ${side} side of the Revisions tab`, async () => {
        await flowsPage.gotoFilteredOn(flowId)
        await flowsPage.openFlowAndExpectItsPage(flowId)
        await flowPage.openRevisions()
        await expectVersionShown(flowPage.comparedRevisionContent, flowId, REPLACED, "before the restore, the right side")
        await flowPage.selectRevision(side, RESTORED_REVISION, offered)

        await expectVersionShown(pickedContent, flowId, RESTORED, `the ${side} side`)
    })

    await test.step("Restore it", async () => {
        await flowPage.restoreSelectedRevision(side, shared.namespace, flowId, RESTORED_REVISION)
    })

    await test.step("The flow holds exactly the content of version 2, as a new current version", async () => {
        await expect.poll(() => readFlow(flowsApi, flowId), {message: "the flow holds the restored version"})
            .toEqual({status: 200, revision: NEW_REVISION, source: sourceOf(flowId, RESTORED)})
        await expect(flowPage.comparedRevision, "the restored version is the current one").toContainText(`Revision ${NEW_REVISION} (current)`)
        await expectVersionShown(flowPage.comparedRevisionContent, flowId, RESTORED, "after the restore, the right side")
    })

    await test.step("Its editor shows the restored content without a reload", async () => {
        await flowPage.openEditor()

        await expectVersionShown(editor.editor(FLOW_TAB), flowId, RESTORED, "without a reload, the editor")
        await expect(editorSource, "without a reload, the editor holds the restored content").toHaveValue(sourceOf(flowId, RESTORED))
    })

    await test.step("Its editor still shows it after a reload", async () => {
        await flowPage.page.reload()

        await expectVersionShown(editor.editor(FLOW_TAB), flowId, RESTORED, "after a reload, the editor")
        await expect(editorSource, "after a reload, the editor holds the restored content").toHaveValue(sourceOf(flowId, RESTORED))
    })

    await test.step("The versions before the restore stay readable, and only one was added", async () => {
        await flowPage.openRevisions()
        await expect(flowPage.comparedRevision, "after a reload, no version came after the restored one").toContainText(`Revision ${NEW_REVISION} (current)`)

        for (const {revision, version} of VERSIONS_BEFORE_RESTORE) {
            await flowPage.selectRevision("left", revision, ["Revision 1", "Revision 2", "Revision 3", "Revision 4"])
            await expectVersionShown(flowPage.selectedRevisionContent, flowId, version, `revision ${revision}, on the left side,`)
        }
        await expectVersionsViaApi(flowsApi, flowId)
    })

    await test.step("The next execution, started from its page, uses the restored content", async () => {
        await flowPage.openExecuteDialog()
        const executionId = await flowPage.executeWithInputAndExpectItsPage("after-restore")

        await expectSucceededWithLogs(executionsApi, executionId, [`${RESTORED}: after-restore`])
        await executionPage.openLogs()
        await expect(executionPage.logMessages, `messages shown for execution ${executionId}`).toHaveText([`${RESTORED}: after-restore`])
    })
}

test.describe("Restore an earlier version of a flow", () => {
    // The fixture creates version 1 from this file and runs it once.
    test.use({flow: {fileName: "versioned.yaml", flowId: versionedFlowId}})

    test.beforeEach(async ({executionsApi, flowsApi}) => {
        for (const version of [RESTORED, INTERMEDIATE, REPLACED]) {
            await expectAccepted(
                await flowsApi.requestFlowUpdateViaApi(shared.namespace, executionsApi.flowId, sourceOf(executionsApi.flowId, version)),
                `saving the ${version}`,
            )
        }
    })

    // Executions started from the UI are unknown to the fixture until they are looked up here, even after a failure.
    test.afterEach(async ({executionsApi}) => {
        await executionsApi.trackExecutionsOfFlowViaApi()
    })

    test("When I restore an earlier version of a flow, the flow takes back exactly the content of that version, the versions before stay readable, and the next execution uses the restored content", { tag: ["@journey-revenir-a-une-version-precedente-d-un-flow"] }, async ({executionsApi, flowsApi, flowsPage, flowPage, executionPage}) => {
        await restoreOnScreen("left", ["Revision 1", "Revision 2", "Revision 3"], {executionsApi, flowsApi, flowsPage, flowPage, executionPage})
    })

    test("When I restore an earlier version of a flow from the right side of the comparison, the flow takes back exactly the content of that version, the versions before stay readable, and the next execution uses the restored content", { tag: ["@journey-revenir-a-une-version-precedente-d-un-flow"] }, async ({executionsApi, flowsApi, flowsPage, flowPage, executionPage}) => {
        await restoreOnScreen("right", ["Revision 1", "Revision 2", "Revision 4 (current)"], {executionsApi, flowsApi, flowsPage, flowPage, executionPage})
    })

    test("By the API, when I restore an earlier version of a flow, the flow takes back exactly the content of that version, the versions before stay readable, and the next execution uses the restored content", { tag: ["@journey-revenir-a-une-version-precedente-d-un-flow"] }, async ({executionsApi, flowsApi}) => {
        const flowId = executionsApi.flowId

        await test.step("Before the restore, the flow holds and runs the version to replace", async () => {
            await expectReplacedVersionHeldAndRun(flowsApi, executionsApi)
        })

        // There is no restore endpoint: like the Restore button, read the version and save its content again.
        await test.step("Restore version 2", async () => {
            const {source} = await expectAccepted(
                await flowsApi.requestFlowRevisionViaApi(shared.namespace, flowId, RESTORED_REVISION),
                `reading revision ${RESTORED_REVISION}`,
            )
            await expectAccepted(await flowsApi.requestFlowUpdateViaApi(shared.namespace, flowId, source), "saving the restored content")
        })

        await test.step("The flow holds exactly the content of version 2, as a new current version", async () => {
            expect(await readFlow(flowsApi, flowId), "the flow holds the restored version")
                .toEqual({status: 200, revision: NEW_REVISION, source: sourceOf(flowId, RESTORED)})
        })

        await test.step("The versions before the restore stay readable, and only one was added", async () => {
            await expectVersionsViaApi(flowsApi, flowId)
        })

        await test.step("The next execution uses the restored content", async () => {
            await expectSucceededWithLogs(executionsApi, await startExecutionViaApi(executionsApi), [`${RESTORED}: test`])
        })
    })
})
