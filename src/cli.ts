import { runCli } from './cli-commands.ts'

process.umask(0o077)

runCli(process.argv.slice(2), { env: process.env, cwd: process.cwd(), listen: true })
  .then((res) => {
    if (res.closeServer) {
      const info = res.output as { origin: string; mode: string; timezone: string; custodyRing: string }
      console.log(
        `ETNOS ${info.mode} (${info.custodyRing}, ${info.timezone}): ${info.origin} (JSON API; local credentials; live AT writes disabled)`,
      )
      const stop = () => {
        void res.closeServer!().finally(() => process.exit(0))
      }
      process.on('SIGINT', stop)
      process.on('SIGTERM', stop)
    } else {
      console.log(JSON.stringify(res.output))
    }
  })
  .catch((e) => {
    console.error(e instanceof Error ? e.message : 'Command failed')
    process.exitCode = 1
  })
