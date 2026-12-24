import {APIRequestContext} from "playwright/test"
import {shared} from "../fixtures/shared"
import {BaseApi} from "./base.api"

export class ExecutionsApi extends BaseApi {
    private readonly executionIds: string[] = []

    constructor(public readonly requests: APIRequestContext, public readonly flowId: string, protected readonly baseURL: string | undefined) {
        super(requests, baseURL)
    }

    /** The execution the fixture started, i.e. the first one this helper created. */
    get firstExecutionId(): string {
        return this.executionIds[0]
    }

    async generateExecutionViaApi(labels: [string, string][] = []) {
        const formData = new FormData()
        formData.append("INPUT_A", "test")

        const params = new URLSearchParams()
        labels.forEach((tuple) => {
            params.append("labels", `${tuple[0]}:${tuple[1]}`)
        })

        const response = this.request.post(`${this.apiUrl}/executions/${shared.namespace}/${this.flowId}`, {
            headers: {
                "Accept": "application/json",
                "Authorization": ExecutionsApi.AUTH,
            },
            params,
            multipart: formData,
        })

        const status = (await response).status()

        if (status !== 200) {
            throw new Error(`Execution creation failed with HTTP ${status}: ${await (await response).text()}`)
        }

        const responseJson = await (await response).json()

        this.executionIds.push(responseJson["id"])

        return responseJson["id"] as string
    }

    /** Asks the server to run the flow and returns its raw answer, refusal included; an accepted run is cleaned up like the others. */
    async requestExecutionViaApi() {
        const formData = new FormData()
        formData.append("INPUT_A", "test")

        const response = await this.request.post(`${this.apiUrl}/executions/${shared.namespace}/${this.flowId}`, {
            headers: {
                "Accept": "application/json",
                "Authorization": ExecutionsApi.AUTH,
            },
            multipart: formData,
        })

        if (response.ok()) {
            this.executionIds.push((await response.json())["id"])
        }

        return response
    }

    async generateWebhookExecutionViaApi(key: string, headers: Record<string, string> = {}) {
        const response = await this.request.get(`${this.apiUrl}/executions/webhook/${shared.namespace}/${this.flowId}/${key}`, {
            headers: {
                "Accept": "application/json",
                "Authorization": ExecutionsApi.AUTH,
                ...headers,
            },
        })

        if (response.status() !== 200) {
            throw new Error(`Webhook execution creation failed with HTTP ${response.status()}: ${await response.text()}`)
        }

        const responseJson = await response.json()
        this.executionIds.push(responseJson["id"])

        return responseJson
    }

    /** Concurrent bulk variant of {@link generateExecutionViaApi} — the calls are independent. */
    async generateExecutionsViaApi(count: number, labels: [string, string][] = []) {
        await Promise.all(Array.from({length: count}, () => this.generateExecutionViaApi(labels)))
    }

    /** The execution as the server stores it: its state and the task runs that were started. */
    async getExecutionViaApi(executionId: string): Promise<{state: {current: string}, taskRunList?: {taskId: string, state: {current: string}}[]}> {
        const response = await this.request.get(`${this.apiUrl}/executions/${executionId}`, {
            headers: {
                "Accept": "application/json",
                "Authorization": ExecutionsApi.AUTH,
            },
        })

        if (response.status() !== 200) {
            throw new Error(`Reading execution ${executionId} failed with HTTP ${response.status()}`)
        }

        return response.json()
    }

    /** Asks the server for one execution and returns its raw answer, a missing execution included. */
    async requestStoredExecutionViaApi(executionId: string) {
        return this.request.get(`${this.apiUrl}/executions/${executionId}`, {
            headers: {
                "Accept": "application/json",
                "Authorization": ExecutionsApi.AUTH,
            },
        })
    }

    /** Asks the server for the logs of one execution and returns its raw answer. */
    async requestLogsViaApi(executionId: string) {
        return this.request.get(`${this.apiUrl}/logs/${executionId}`, {
            headers: {
                "Accept": "application/json",
                "Authorization": ExecutionsApi.AUTH,
            },
        })
    }

    /** The executions the server holds for this helper's flow, whoever started them. */
    async searchExecutionIdsOfFlowViaApi(): Promise<string[]> {
        const response = await this.request.get(`${this.apiUrl}/executions/search`, {
            headers: {
                "Accept": "application/json",
                "Authorization": ExecutionsApi.AUTH,
            },
            params: {
                "filters[namespace][EQUALS]": shared.namespace,
                "filters[flowId][EQUALS]": this.flowId,
                "size": 100,
            },
        })

        if (response.status() !== 200) {
            throw new Error(`Searching executions of ${this.flowId} failed with HTTP ${response.status()}`)
        }

        return (await response.json()).results.map((execution: {id: string}) => execution.id)
    }

    /** Hands executions started from the UI over to {@link removeExecutionsViaApi}. */
    async trackExecutionsOfFlowViaApi() {
        for (const executionId of await this.searchExecutionIdsOfFlowViaApi()) {
            if (!this.executionIds.includes(executionId)) {
                this.executionIds.push(executionId)
            }
        }
    }

    async removeExecutionsViaApi() {
        await Promise.all(this.executionIds.map(async (executionId) => {
            const params = new URLSearchParams()
            params.append("deleteLogs", "true")
            params.append("deleteMetric", "true")
            params.append("deleteStorage", "true")

            const status = (await this.request.delete(`${this.apiUrl}/executions/${executionId}`, {
                headers: {
                    "Authorization": ExecutionsApi.AUTH,
                },
                params,
            })).status()

            if (status !== 204) {
                throw new Error(`Deletion of execution ${executionId} failed with HTTP ${status}`)
            }
        }))
    }

}
