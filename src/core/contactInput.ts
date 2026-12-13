export function validContact(value: string) {
  return (
    /^@[A-Za-z0-9_]{5,32}$/.test(value) ||
    (/^\+?[0-9 ()-]+$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, '')))
  )
}
