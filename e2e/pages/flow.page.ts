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
    /** The left side of the comparison in the Revisions tab: the older version, unless one was picked. */
    get selectedRevisionContent() {
        return this.revisionDiff.locator(".editor.original")
    }

    /** The right side of the comparison in the Revisions tab. */
    get comparedRevisionContent() {
        return this.revisionDiff.locator(".editor.modified")
    }

    /** The version picked on the right side of the comparison. */
    get comparedRevision() {
        return this.page.locator('[data-test="revision-right"]')
    }

    private get revisionDiff() {
        return this.page.locator('[data-test="revision-diff"]')
    }

    async openRevisions() {
        await this.page.getByRole("tab", {name: "Revisions", exact: true}).click()

        await expect(this.revisionDiff, "the comparison of two versions is shown").toBeVisible()
    }

    async openEditor() {
        await this.page.getByRole("tab", {name: "Edit", exact: true}).click()

        await expect(this.page, "the editor of the flow opens").toHaveURL(/\/flows\/edit\/[^/]+\/[^/]+\/edit/)
    }

    /** Picks a version on one side of the comparison, whose list must offer exactly `offered` (it leaves out the version shown on the other side). */
    async selectRevision(side: "left" | "right", revision: number, offered: string[]) {
        await this.page.locator(`[data-test="revision-${side}"]`).click()

        await expect.poll(
            () => this.page.getByRole("option").getByText(/^\s*Revision \d+/).allInnerTexts(),
            {message: `versions offered on the ${side} side, to pick revision ${revision}`},
        ).toEqual(offered)
        await this.page.getByRole("option")
            .filter({has: this.page.getByText(`Revision ${revision}`, {exact: true})})
            .click()
    }

    /** Restores the version picked on that side with {@link selectRevision}. */
    async restoreSelectedRevision(side: "left" | "right", namespace: string, flowId: string, revision: number) {
        const restoreButton = this.page.getByTestId(`restore-${side}`)
        await expect(restoreButton, `the ${side} Restore button is enabled for revision ${revision}`).toBeEnabled()
        await restoreButton.click()

        const confirmation = this.page.getByRole("dialog", {name: "Confirmation"})
        await expect(confirmation, "the confirmation names the version to restore").toContainText(`restore the revision ${revision}?`)

        const saves: Response[] = []
        const recordSave = (response: Response) => {
            if (response.request().method() === "PUT" && new URL(response.url()).pathname.endsWith(`/flows/${namespace}/${flowId}`)) {
                saves.push(response)
            }
        }
        this.page.on("response", recordSave)
        await confirmation.getByRole("button", {name: "OK", exact: true}).click()

        await expect.poll(
            () => Promise.all(saves.map(async (save) => save.ok() ? {status: save.status()} : {status: save.status(), body: await save.text()})),
            {message: `answers of the server to the saves the ${side} Restore button sent`},
        ).toEqual([{status: 200}])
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
        await expect(this.executeDialogButton, "the flow can be executed").toBeEnabled()
        await this.executeDialogButton.click()

        const executionUrl = /\/executions\/[^/]+\/[^/]+\/([A-Za-z0-9]+)/
        await expect(this.page, "the page of the new execution opens").toHaveURL(executionUrl)
        return this.page.url().match(executionUrl)![1]
    }
}
