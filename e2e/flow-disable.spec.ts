import {test, expect} from "./fixtures/executions.fixture"
import {shared} from "./fixtures/shared"

test.describe("Disable a flow so it can no longer run", () => {
    test.use({flow: {fileName: "hello.yaml", flowId: "my-hello-flow-1"}})

    // Executions started from the UI are unknown to the fixture until they are looked up here, even after a failure.
    // If this lookup throws, the fixture teardown still removes the flow and the executions it already tracks.
    test.afterEach(async ({executionsApi}) => {
        await executionsApi.trackExecutionsOfFlowViaApi()
    })

    test("A flow disabled from the flows list cannot be executed from its row or its page, even after a reload, and runs again once enabled", { tag: ["@journey-desactiver-un-flow-pour-l-empecher-de-tourner"] }, async ({executionsApi, flowsApi, flowsPage, flowPage, executionPage}) => {
        const flowId = executionsApi.flowId

        await test.step("Disable the flow from the flows list", async () => {
            await flowsPage.gotoFilteredOn(flowId)
            await flowsPage.selectFlow(flowId)
            await flowsPage.disableSelectedFlows()
        })

        await test.step("Its row in the list no longer lets it be executed", async () => {
            await flowsPage.openExecuteDialogFromRow(flowId)
            await flowPage.expectExecuteDialogOpen()

            await expect(flowPage.executeDialogButton).toBeDisabled()
            await expect(flowPage.disabledFlowAlert).toBeVisible()
            await flowPage.closeExecuteDialog()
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

        await test.step("No execution was created while it was disabled", async () => {
            expect(await executionsApi.searchExecutionIdsOfFlowViaApi()).toEqual([executionsApi.firstExecutionId])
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

        // The refusal body is a generic "Internal server error" problem that does not name the cause (see CONSTATS.md n° 1),
        // so the refusal is proven by the absence of any new execution rather than by its message.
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

    test("By the API, running a disabled flow is refused with the documented 409", async ({executionsApi, flowsApi}) => {
        // CONSTATS.md n° 1: ExecutionController.java:1061 documents a 409 for a disabled flow, but FlowService.java:1266
        // throws an IllegalStateException that KestraProblemMappings.java:64-67 deliberately leaves unmapped, hence a 500.
        test.fail(true, "constat n° 1 : un flow désactivé est refusé en 500 au lieu du 409 documenté")

        await flowsApi.disableFlowViaApi(shared.namespace, executionsApi.flowId)

        const response = await executionsApi.requestExecutionViaApi()

        expect(response.status()).toBe(409)
    })
})
