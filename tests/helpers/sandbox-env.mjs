// 在导入 worker 模块前把用户目录和临时目录重定向到测试沙箱。
// Windows 的 os.tmpdir() 读取 TEMP/TMP（不是 TMPDIR），os.homedir() 读取
// USERPROFILE，所以这些变量要一起设置，避免测试读写真实的
// %TEMP%\orca-llm-router 备份、~/.claude/settings.json 等用户配置。
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const sandbox = mkdtempSync(join(tmpdir(), 'orca-test-sandbox-'))
const temp = join(sandbox, 'tmp')
mkdirSync(temp, { recursive: true })

const keys = ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'TMPDIR', 'TEMP', 'TMP', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR']
const previous = new Map(keys.map((key) => [key, process.env[key]]))

process.env.HOME = sandbox
process.env.USERPROFILE = sandbox
process.env.XDG_CONFIG_HOME = join(sandbox, 'xdg')
process.env.TMPDIR = temp
process.env.TEMP = temp
process.env.TMP = temp
process.env.CODEX_HOME = join(sandbox, 'codex')
delete process.env.CLAUDE_CONFIG_DIR

process.on('exit', () => {
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  rmSync(sandbox, { recursive: true, force: true })
})
