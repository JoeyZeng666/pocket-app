import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

export async function browser() {
  const executablePath = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    chromium.executablePath(),
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)']]
      .filter(Boolean)
      .flatMap(dir => [
        join(dir, 'Google/Chrome/Application/chrome.exe'),
        join(dir, 'Microsoft/Edge/Application/msedge.exe'),
      ]),
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find(path => path && existsSync(path))
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !/(?:SECRET|TOKEN|KEY|PASSWORD)/i.test(k)),
  )
  return chromium.launch({ executablePath, env })
}

// A failed script shows a diagnostic in the app instead of producing a file.
export async function waitForOutput(frame, output) {
  const error = frame.getByRole('alert')
  await output.or(error).first().waitFor()
  if (await error.count()) throw Error(await error.first().innerText())
}
