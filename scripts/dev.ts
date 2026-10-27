import { runGateway } from '../src/runtime/libraryGateway'

const root = process.cwd()
const port = Number(Bun.env.SAGA_GATEWAY_PORT ?? 34390)
const demoPort = Number(Bun.env.SAGA_DEMO_API_PORT ?? 34392)
const personalPort = Number(Bun.env.SAGA_PERSONAL_API_PORT ?? 34393)
const webPort = Number(Bun.env.SAGA_WEB_PORT ?? 34391)
if (!Number.isInteger(webPort) || webPort < 1 || webPort > 65535) throw new Error('SAGA_WEB_PORT must be a valid TCP port')
const webOrigins = [`http://localhost:${webPort}`, `http://127.0.0.1:${webPort}`]
const dataRoot = Bun.env.SAGA_DATA_ROOT ?? `${root}/.saga-data`
const cleanEnv = { PATH: Bun.env.PATH ?? '', HOME: Bun.env.HOME ?? '', TMPDIR: Bun.env.TMPDIR ?? '/tmp', TERM: Bun.env.TERM ?? 'xterm', SAGA_WEB_PORT: String(webPort), SAGA_API_PORT: String(port), SAGA_WEB_ORIGINS: webOrigins.join(',') }
let web: ReturnType<typeof Bun.spawn> | undefined
let stopping = false
let gateway: Awaited<ReturnType<typeof runGateway>> | undefined
async function stop() {
  if (stopping) return
  stopping = true
  web?.kill('SIGTERM')
  if (web) await Promise.race([web.exited, Bun.sleep(2500)])
  if (web?.exitCode === null) { web.kill('SIGKILL'); await web.exited }
  if (gateway) await gateway.stop()
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { void stop().then(() => process.exit(0)) })
try {
  gateway = await runGateway({ host: '127.0.0.1', port, demoPort, personalPort, dataRoot, webOrigins })
  web = Bun.spawn(['bunx', '--bun', 'vite', '--host', '127.0.0.1', '--config', '../../vite.config.ts'], { cwd: `${root}/src/web`, env: cleanEnv, stdout: 'inherit', stderr: 'inherit' })
  console.log(`[saga] web http://127.0.0.1:${webPort}; gateway :${port}; demo API :${demoPort}; personal API :${personalPort}`)
  const code = await web.exited
  await stop()
  process.exitCode = code
} catch (error) {
  console.error('[saga] startup failed:', error instanceof Error ? error.message : error)
  await stop()
  process.exitCode = 1
}
