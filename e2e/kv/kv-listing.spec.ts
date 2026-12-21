import {v4 as uuid} from "uuid"

import {expect, test} from "./kv.fixture"

/**
 * The KV list is what people scan to find an entry again, so entries written one after the
 * other must show up together, in the order they were saved.
 */
test.describe("KV Store — listing", () => {
    test("entries saved one after the other are listed in the order they were saved", async ({kvApi, kvPage}) => {
        const batch = "e2e_kv_listing"
        const first = kvApi.track(`${batch}_${uuid().replace(/-/g, "_")}`)
        const second = kvApi.track(`${batch}_${uuid().replace(/-/g, "_")}`)

        await kvApi.setKvViaApi(first, "saved first")
        await kvApi.setKvViaApi(second, "saved second")

        await kvPage.goto()

        const rows = kvPage.page.getByRole("row").filter({hasText: batch})
        await expect(rows).toHaveCount(2)

        const listed = (await rows.allInnerTexts()).map(text => text.split("\n").map(line => line.trim()).find(line => line.startsWith(batch)))
        expect(listed).toEqual([first, second])
    })
})
