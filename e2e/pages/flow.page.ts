import {expect} from "@playwright/test"

import {BasePage} from "./base.page"

/** The page of one flow (`/ui/main/flows/edit/<namespace>/<flow>`), and the dialog its Execute button opens. */
export class FlowPage extends BasePage {
    private get executeDialog() {
        return this.page.getByRole("dialog").filter({hasText: "Execute the flow"})
    }

    get disabledFlowAlert() {
        return this.executeDialog.getByRole("alert").filter({hasText: "This flow is disabled"})
    }

    get executeDialogButton() {
        return this.executeDialog.getByRole("button", {name: "Execute", exact: true})
    }

    async expectExecuteDialogOpen() {
        await expect(this.executeDialog).toBeVisible()
    }

    async closeExecuteDialog() {
        await this.executeDialog.getByRole("button", {name: "Cancel", exact: true}).click()

        await expect(this.executeDialog).toBeHidden()
    }

    async openExecuteDialog() {
        await this.page.getByRole("button", {name: "Execute", exact: true}).click()

        await expect(this.executeDialog).toBeVisible()
    }

    /** Fills the flow's single input, runs it and returns the id of the execution the app opens. */
    async executeWithInput(value: string) {
        await this.executeDialog.getByTestId("monaco-editor").getByRole("textbox").fill(value)
        await this.executeDialogButton.click()

        await this.page.waitForURL(/\/executions\/[^/]+\/[^/]+\/[A-Za-z0-9]+/)
        return this.page.url().match(/\/executions\/[^/]+\/[^/]+\/([A-Za-z0-9]+)/)![1]
    }
}
