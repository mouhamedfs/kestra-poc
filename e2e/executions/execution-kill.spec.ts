import {test, expect} from "../fixtures/executions.fixture"
import {shared} from "../fixtures/shared"

test.describe("Execution's view Kill", () => {
    // Each test drives a real, long-running execution on the shared Kestra instance.
    test.describe.configure({mode: "default"})

    // `wait` sleeps for minutes; `never_started` is the task that follows it.
    test.use({flow: {fileName: "long-running-then-log.yaml", flowId: "long-running-then-log"}})

    test("Killing a running execution marks it Killed, never starts the next task and survives a reload", { tag: ["@journey-arreter-une-execution-en-cours"] }, async ({executionsApi, executionPage}) => {
        // The fixture already started one execution of this flow: it is the one to stop.
        const executionId = executionsApi.firstExecutionId

        await test.step("Open the running execution", async () => {
            await executionPage.goto(shared.namespace, executionsApi.flowId, executionId)

            await executionPage.expectStateToBe("Running")
            await expect(executionPage.taskRow("wait")).toBeVisible()
            await expect.poll(async () => (await executionsApi.getExecutionViaApi(executionId)).state.current).toBe("RUNNING")
        })

        await test.step("Kill it from its page", async () => {
            await executionPage.clickOnKillCurrentOnly()
        })

        await test.step("The execution is Killed and the task that had not started never starts", async () => {
            await expect.poll(async () => (await executionsApi.getExecutionViaApi(executionId)).state.current, {timeout: 30000}).toBe("KILLED")
            await executionPage.expectStateToBe("Killed")

            // The running task is listed (the Gantt is loaded), so the missing row is a real absence.
            await expect(executionPage.taskRow("wait")).toBeVisible()
            await expect(executionPage.taskRow("never_started")).toHaveCount(0)
            const taskIds = (await executionsApi.getExecutionViaApi(executionId)).taskRunList?.map((taskRun) => taskRun.taskId)
            expect(taskIds).toEqual(["wait"])
        })

        await test.step("After a reload the execution is still marked Killed", async () => {
            await executionPage.page.reload()

            await executionPage.expectStateToBe("Killed")
            await expect(executionPage.taskRow("wait")).toBeVisible()
            await expect(executionPage.taskRow("never_started")).toHaveCount(0)
        })
    })
})
