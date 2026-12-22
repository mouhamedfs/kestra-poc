import {test, expect} from "./fixtures/executions.fixture"
import {shared} from "./fixtures/shared"

test.describe("Disable a flow so it can no longer run", () => {
    // Both tests disable and enable real flows on the shared Kestra instance.
    test.describe.configure({mode: "default"})

    test.use({flow: {fileName: "hello.yaml", flowId: "my-hello-flow-1"}})

    // Executions started from the UI are unknown to the fixture until they are looked up here, even after a failure.
    test.afterEach(async ({executionsApi}) => {
        await executionsApi.trackExecutionsOfFlowViaApi()
    })

    test("A flow disabled from the flows list cannot be executed from its page, even after a reload, and runs again once enabled", { tag: ["@journey-desactiver-un-flow-pour-l-empecher-de-tourner"] }, async ({executionsApi, flowsApi, flowsPage, flowPage, executionPage}) => {
        const flowId = executionsApi.flowId

        await test.step("Disable the flow from the flows list", async () => {
            await flowsPage.gotoFilteredOn(flowId)
            await flowsPage.selectFlow(flowId)
            await flowsPage.disableSelectedFlows()
        })

        await test.step("Its page no longer lets it be executed", async () => {
            await flowsPage.openFlow(flowId)
            await flowPage.openExecuteDialog()

            await expect(flowPage.executeDialogButton).toBeDisabled()
            await expect(flowPage.disabledFlowAlert).toBeVisible()
            await expect.poll(async () => (await flowsApi.getFlowViaApi(shared.namespace, flowId)).disabled).toBe(true)
        })

        await test.step("After a reload it still cannot be executed", async () => {
            await flowPage.page.reload()
            await flowPage.openExecuteDialog()

            await expect(flowPage.executeDialogButton).toBeDisabled()
            await expect(flowPage.disabledFlowAlert).toBeVisible()
        })

        await test.step("Enable it again from the flows list", async () => {
            await flowsPage.gotoFilteredOn(flowId)
            await flowsPage.selectFlow(flowId)
            await flowsPage.enableSelectedFlows()

            await expect.poll(async () => (await flowsApi.getFlowViaApi(shared.namespace, flowId)).disabled).toBe(false)
        })

        await test.step("An execution started from its page succeeds again", async () => {
            await flowsPage.openFlow(flowId)
            await flowPage.openExecuteDialog()
            await expect(flowPage.disabledFlowAlert).toHaveCount(0)

            const executionId = await flowPage.executeWithInput("enabled-again")

            await expect.poll(async () => (await executionsApi.getExecutionViaApi(executionId)).state.current).toBe("SUCCESS")
            await executionPage.expectStateToBe("Success")
        })
    })

    test("By the API, a disabled flow refuses to run, still does after reading it back, and runs again once enabled", { tag: ["@journey-desactiver-un-flow-pour-l-empecher-de-tourner"] }, async ({executionsApi, flowsApi}) => {
        const flowId = executionsApi.flowId
        // The fixture already ran the flow once.
        expect(await executionsApi.searchExecutionIdsOfFlowViaApi()).toEqual([executionsApi.firstExecutionId])

        await test.step("Disable the flow", async () => {
            await flowsApi.disableFlowViaApi(shared.namespace, flowId)
        })

        await test.step("The server refuses to run it", async () => {
            const response = await executionsApi.requestExecutionViaApi()

            expect(response.ok(), `HTTP ${response.status()}`).toBe(false)
            expect(await executionsApi.searchExecutionIdsOfFlowViaApi()).toEqual([executionsApi.firstExecutionId])
        })

        await test.step("Read back, the flow is still disabled and still refused", async () => {
            expect((await flowsApi.getFlowViaApi(shared.namespace, flowId)).disabled).toBe(true)

            const response = await executionsApi.requestExecutionViaApi()

            expect(response.ok(), `HTTP ${response.status()}`).toBe(false)
            expect(await executionsApi.searchExecutionIdsOfFlowViaApi()).toEqual([executionsApi.firstExecutionId])
        })

        await test.step("Enabled again, an execution succeeds", async () => {
            await flowsApi.enableFlowViaApi(shared.namespace, flowId)
            expect((await flowsApi.getFlowViaApi(shared.namespace, flowId)).disabled).toBe(false)

            const response = await executionsApi.requestExecutionViaApi()
            expect(response.ok(), `HTTP ${response.status()}`).toBe(true)
            const executionId = (await response.json())["id"]

            await expect.poll(async () => (await executionsApi.getExecutionViaApi(executionId)).state.current).toBe("SUCCESS")
        })
    })
})
