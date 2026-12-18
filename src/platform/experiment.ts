export function assignment(setting: string, session: string) {
  return setting === 'form' || (setting === 'split' && parseInt(session.slice(0, 2), 16) % 2 === 1)
    ? 'form'
    : 'configurator'
}
