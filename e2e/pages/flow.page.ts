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

    /** The left side of the comparison in the Revisions tab: the version picked with {@link selectRevision}. */
    get selectedRevisionContent() {
        return this.revisionDiff.locator(".editor.original")
    }

    /** The right side of the comparison in the Revisions tab. */
    get comparedRevisionContent() {
        return this.revisionDiff.locator(".editor.modified")
    }

    get comparedRevision() {
        return this.page.locator('[data-test="revision-right"]')
    }

    private get revisionDiff() {
        return this.page.locator('[data-test="revision-diff"]')
    }

    async openRevisions() {
        await this.page.getByRole("tab", {name: "Revisions", exact: true}).click()

        await expect(this.revisionDiff).toBeVisible()
    }

    async openEditor() {
        await this.page.getByRole("tab", {name: "Edit", exact: true}).click()
        await this.page.waitForURL(/\/flows\/edit\/[^/]+\/[^/]+\/edit/)
    }

    async selectRevision(revision: number) {
        await this.page.locator('[data-test="revision-left"]').click()
        await this.page.getByRole("option")
            .filter({has: this.page.getByText(`Revision ${revision}`, {exact: true})})
            .click()
    }

    /** Restores the version picked with {@link selectRevision}. */
    async restoreSelectedRevision() {
        await this.page.getByTestId("restore-left").click()

        const saved = this.page.waitForResponse(
            (response) => /\/flows\/[^/]+\/[^/?]+\?/.test(response.url()) && response.request().method() === "PUT",
        )
        await this.page.getByRole("button", {name: "OK", exact: true}).click()
        await saved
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
