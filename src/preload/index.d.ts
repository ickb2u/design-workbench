export interface WorkbenchBridgeApi {
  workspace: {
    getInfo: () => Promise<{ projectDir: string; projectName: string }>
    openFolder: () => Promise<boolean>
    selectProjectDir: () => Promise<{ projectDir: string; projectName: string } | null>
    importImage: (category: string) => Promise<
      Array<{
        id: string
        name: string
        category: string
        filePath: string
        previewUrl?: string
        createdAt: string
      }>
    >
    saveCanvas: (payload: unknown) => Promise<boolean>
    loadCanvas: () => Promise<unknown | null>
  }
  gateway: {
    getConfig: () => Promise<Record<string, unknown>>
    updateConfig: (partial: Record<string, unknown>) => Promise<Record<string, unknown>>
    runAgentTask: (request: { prompt: string; skill?: string; attachments?: string[] }) => Promise<{
      status: string
      provider: string
      loadedSkills: string[]
      steps: string[]
      summary: string
      images: Array<{ id: string; title: string; url: string }>
    }>
    generateImages: (request: {
      prompt: string
      count: number
      ratio: string
      model: string
      nodeType: string
    }) => Promise<Array<{ id: string; title: string; url: string }>>
  }
}

declare global {
  interface Window {
    workbenchApi?: WorkbenchBridgeApi
  }
}
