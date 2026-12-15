declare module 'gltf-validator' {
  export function validateBytes(
    data: Uint8Array,
    options?: { format?: string; maxIssues?: number; ignoredIssues?: string[] },
  ): Promise<{
    issues: {
      numErrors: number
      truncated: boolean
      messages: { code: string; severity: number; message: string }[]
    }
  }>
}
