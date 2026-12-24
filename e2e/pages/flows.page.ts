import {expect} from "@playwright/test"

import {BasePage} from "./base.page"

export class FlowsPage extends BasePage {
    async goto() {
        await this.page.goto("/ui/main/flows")

        await expect(this.page.getByRole("heading", {name: "Flows"})).toBeVisible()
    }

    async gotoFilteredOn(flowId: string) {
        await this.page.goto(`/ui/main/flows?filters[q][EQUALS]=${flowId}`)

        await expect(this.row(flowId)).toBeVisible()
    }

    row(flowId: string) {
        return this.page.getByRole("row", {name: flowId})
    }

    async selectFlow(flowId: string) {
        // The "Select this row" checkbox input is visually hidden: its wrapping label is what takes the click.
        await this.row(flowId).locator("label.kel-checkbox").click()
    }

    async disableSelectedFlows() {
        await this.page.getByRole("button", {name: "Disable", exact: true}).click()
        await this.confirmBulkAction("/flows/disable/by-ids")
    }

    async enableSelectedFlows() {
        await this.page.getByRole("button", {name: "Enable", exact: true}).click()
        await this.confirmBulkAction("/flows/enable/by-ids")
    }

    /** Opens, from the flow's row, the same Execute dialog as the flow page (`FlowPage`). */
    async openExecuteDialogFromRow(flowId: string) {
        await this.row(flowId).getByRole("button", {name: "Execute", exact: true}).click()
    }

    async openFlow(flowId: string) {
        await this.row(flowId).getByRole("link", {name: flowId, exact: true}).click()

        // The link lands on the flow root, which then redirects to its default tab and re-renders the page.
        await this.page.waitForURL(new RegExp(`/flows/edit/[^/]+/${flowId}/edit`))
    }

    /** Same gesture as {@link openFlow}, but a flow page that never opens fails on a check rather than on the test timeout. */
    async openFlowAndExpectItsPage(flowId: string) {
        await this.row(flowId).getByRole("link", {name: flowId, exact: true}).click()

        await expect(this.page, `the page of flow ${flowId} opens`).toHaveURL(new RegExp(`/flows/edit/[^/]+/${flowId}/edit`))
    }

    private async confirmBulkAction(path: string) {
        const accepted = this.page.waitForResponse(
            (response) => response.url().includes(path) && response.request().method() === "POST",
        )
        await this.page.getByRole("button", {name: "OK", exact: true}).click()
        await accepted
    }
}
