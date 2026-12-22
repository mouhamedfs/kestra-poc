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
        await this.row(flowId).locator("label.kel-checkbox").click()
    }

    async disableSelectedFlows() {
        await this.page.getByRole("button", {name: "Disable"}).click()
        await this.confirmBulkAction("/flows/disable/by-ids")
    }

    async enableSelectedFlows() {
        await this.page.getByRole("button", {name: "Enable"}).click()
        await this.confirmBulkAction("/flows/enable/by-ids")
    }

    async openFlow(flowId: string) {
        await this.row(flowId).getByRole("link", {name: flowId, exact: true}).click()

        // The link lands on the flow root, which then redirects to its default tab and re-renders the page.
        await this.page.waitForURL(new RegExp(`/flows/edit/[^/]+/${flowId}/edit`))
    }

    private async confirmBulkAction(path: string) {
        const accepted = this.page.waitForResponse(
            (response) => response.url().includes(path) && response.request().method() === "POST",
        )
        await this.page.getByRole("button", {name: "OK", exact: true}).click()
        await accepted
    }
}
