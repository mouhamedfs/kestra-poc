import {expect} from "@playwright/test"

import {BasePage} from "./base.page"

/** The detail page of one execution (`/ui/executions/<namespace>/<flow>/<id>`). */
export class ExecutionPage extends BasePage {
    private get actionsMenu() {
        // Not `getByRole("button", {name: "Actions"})`: each task run row has an "Actions" button too.
        return this.page.locator('[data-test="nav-bar-actions-dropdown-actions"]')
    }

    async goto(namespace: string, flowId: string, executionId: string) {
        await this.page.goto(`/ui/executions/${namespace}/${flowId}/${executionId}`)

        await expect(this.actionsMenu).toBeVisible()
    }

    async expectStateToBe(state: string) {
        // The status badge of the page header, not the one of a task run row in the Gantt chart.
        await expect(this.page.locator(".execution-banner__status")).toHaveText(state)
    }

    get logMessages() {
        // The message is a bare `pre`, with no role, label or test attribute of its own.
        return this.page.locator(".log-message")
    }

    async openLogs() {
        await this.page.getByRole("tab", {name: "Logs", exact: true}).click()
    }

    async clickOnKillCurrentOnly() {
        await this.actionsMenu.click()
        await this.page.getByRole("menuitem", {name: "Kill current only"}).click()
        // Confirm
        await this.page.getByRole("button", {name: "OK", exact: true}).click()
    }

    /** The task run row of a task in the Gantt chart. Only tasks that actually started get one. */
    taskRow(taskId: string) {
        return this.page.getByText(taskId, {exact: true})
    }
}
