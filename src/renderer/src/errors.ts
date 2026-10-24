// A readable message from an error, without the prefix Electron adds to errors
// thrown in the main process ("Error invoking remote method 'garden:move': Error: ...").
export function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
