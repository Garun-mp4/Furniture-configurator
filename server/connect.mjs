import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'

async function connect() {
  if (existsSync('.env.local')) throw Error('exists')
  if (!process.stdin.isTTY) throw Error('terminal')
  console.log('Вставьте токен отдельного бота из @BotFather и нажмите Enter. Ввод скрыт.')
  const hidden = new Writable({
    write(_chunk, _encoding, done) {
      done()
    },
  })
  const input = createInterface({ input: process.stdin, output: hidden, terminal: true })
  let token
  try {
    token = (await input.question('')).trim()
  } finally {
    input.close()
  }
  if (!/^\d+:[\w-]{25,}$/.test(token)) throw Error('token')
  async function call(method, data) {
    const res = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    })
    if (!res.ok) throw Error('telegram')
    return (await res.json()).result
  }
  const bot = await call('getMe', {})
  const code = randomBytes(16).toString('hex')
  console.log(
    'Откройте ссылку со своего аккаунта и нажмите «Запустить». Ссылка действует три минуты. Не пересылайте её.',
  )
  console.log('https://t.me/' + bot.username + '?start=' + code)
  const limit = Date.now() + 180000
  while (Date.now() < limit) {
    const updates = await call('getUpdates', { timeout: 10 })
    const match = updates.find(
      (u) => u.message?.chat.type === 'private' && u.message.text === '/start ' + code,
    )
    if (match) {
      await writeFile(
        '.env.local',
        'TELEGRAM_BOT_TOKEN=' + token + '\nTELEGRAM_CHAT_ID=' + match.message.chat.id + '\n',
        { flag: 'wx', mode: 0o600 },
      )
      console.log('Личный чат подключён. Перезапустите сервер проекта.')
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }
  throw Error('timeout')
}
connect().catch((e) => {
  console.error(
    {
      exists: 'Файл .env.local уже существует. Проверьте его настройки вручную.',
      terminal: 'Запустите команду в интерактивном терминале.',
      timeout: 'Время ожидания истекло. Запустите подключение ещё раз.',
    }[e.message] ||
      'Подключение не удалось. Проверьте токен, доступ к Telegram и отсутствие других обработчиков у бота.',
  )
  process.exitCode = 1
})
