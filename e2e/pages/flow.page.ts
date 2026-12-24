import {expect} from "@playwright/test"
import type {Response} from "@playwright/test"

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

    // The two sides are Monaco's own editors: same role, no label or test attribute, so only their class tells them apart.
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

        await expect(this.page).toHaveURL(/\/flows\/edit\/[^/]+\/[^/]+\/edit/)
    }

    async selectRevision(revision: number) {
        await this.page.locator('[data-test="revision-left"]').click()

        await expect.poll(
            () => this.page.getByRole("option").getByText(/^\s*Revision \d+/).allInnerTexts(),
            {message: `Revision ${revision} is offered in the list of versions`},
        ).toContain(`Revision ${revision}`)
        await this.page.getByRole("option")
            .filter({has: this.page.getByText(`Revision ${revision}`, {exact: true})})
            .click()
    }

    /** Restores the version picked with {@link selectRevision}. */
    async restoreSelectedRevision(namespace: string, flowId: string, revision: number) {
        const restoreButton = this.page.getByTestId("restore-left")
        await expect(restoreButton).toBeEnabled()
        await restoreButton.click()

        const confirmation = this.page.getByRole("dialog", {name: "Confirmation"})
        await expect(confirmation).toContainText(`restore the revision ${revision}?`)

        const saveStatuses: number[] = []
        const recordSave = (response: Response) => {
            if (response.request().method() === "PUT" && new URL(response.url()).pathname.endsWith(`/flows/${namespace}/${flowId}`)) {
                saveStatuses.push(response.status())
            }
        }
        this.page.on("response", recordSave)
        await confirmation.getByRole("button", {name: "OK", exact: true}).click()

        await expect.poll(() => saveStatuses, {message: "HTTP statuses of the saves the Restore button sent"}).toEqual([200])
        this.page.off("response", recordSave)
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

    /** Same gestures as {@link executeWithInput}, but an execution page that never opens fails on a check rather than on the test timeout. */
    async executeWithInputAndExpectItsPage(value: string) {
        await this.executeDialog.getByTestId("monaco-editor").getByRole("textbox").fill(value)
        await expect(this.executeDialogButton).toBeEnabled()
        await this.executeDialogButton.click()

        const executionUrl = /\/executions\/[^/]+\/[^/]+\/([A-Za-z0-9]+)/
        await expect(this.page, "the page of the new execution opens").toHaveURL(executionUrl)
        return this.page.url().match(executionUrl)![1]
    }
}
