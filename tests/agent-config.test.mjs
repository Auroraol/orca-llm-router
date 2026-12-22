// Agents with file-based provider config get the router provider + fresh model
// list written on every config change, and their original files restored on
// opt-out. These tests use isolated HOME/XDG/TMP dirs via dynamic import.
import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const sandbox = mkdtempSync(join(tmpdir(), 'orca-agent-config-'))
const tempDir = join(sandbox, 'tmp')
mkdirSync(tempDir, { recursive: true })
const previous = {
  HOME: process.env.HOME,
  USERPROFILE: process.env.USERPROFILE,
  XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
  TMPDIR: process.env.TMPDIR,
  TEMP: process.env.TEMP,
  TMP: process.env.TMP,
  CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR
}
process.env.HOME = sandbox
// Windows 的 os.homedir() 读取 USERPROFILE；同时设置避免测试写到真实用户目录。
process.env.USERPROFILE = sandbox
process.env.XDG_CONFIG_HOME = join(sandbox, 'xdg')
// Windows 的 os.tmpdir() 读取 TEMP/TMP 而不是 TMPDIR，三个都要隔离，
// 否则 restoreAgentConfigs() 会读到真实 %TEMP%\orca-llm-router 的备份并回滚真实配置。
process.env.TMPDIR = tempDir
process.env.TEMP = tempDir
process.env.TMP = tempDir
delete process.env.CLAUDE_CONFIG_DIR

const { AGENT_CONFIG_TARGETS, PI_AGENT_DIR, KILO_CONFIG_FILE, restoreAgentConfigs, writeAgentConfigs } = await import('../worker/agent-config.mjs')
const { syntheticModelId } = await import('../worker/agent-catalog.mjs')

test.after(() => {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  rmSync(sandbox, { recursive: true, force: true })
})

test('writes provider + model list into agent config files and restores them', () => {
  const geminiEnv = AGENT_CONFIG_TARGETS.gemini.env
  const geminiSettings = AGENT_CONFIG_TARGETS.gemini.settings
  const aider = AGENT_CONFIG_TARGETS.aider.yaml
  mkdirSync(join(sandbox, '.gemini'), { recursive: true })
  writeFileSync(geminiEnv, 'USER_SETTING=keep\n')
  writeFileSync(geminiSettings, JSON.stringify({ mcp: { servers: {} } }, null, 2))
  writeFileSync(aider, 'auto-commits: true\n')

  const written = writeAgentConfigs(null, {
    base: 'http://127.0.0.1:18080',
    token: 'orca-router',
    modelIds: ['demo/one', 'demo/two']
  })
  assert.ok(written.includes('gemini') && written.includes('aider') && written.includes('continue'))

  const envText = readFileSync(geminiEnv, 'utf8')
  assert.match(envText, /USER_SETTING=keep/)
  assert.match(envText, /GOOGLE_GEMINI_BASE_URL="http:\/\/127\.0\.0\.1:18080"/)
  assert.match(envText, /GEMINI_MODEL="demo\/one"/)
  const settings = JSON.parse(readFileSync(geminiSettings, 'utf8'))
  assert.deepEqual(settings.mcp, { servers: {} })
  assert.equal(settings.env.GOOGLE_GEMINI_BASE_URL, 'http://127.0.0.1:18080')

  const aiderText = readFileSync(aider, 'utf8')
  assert.match(aiderText, /auto-commits: true/)
  assert.match(aiderText, /openai-api-base: http:\/\/127\.0\.0\.1:18080/)
  assert.match(aiderText, /model: openai\/demo\/one/)

  const continueText = readFileSync(AGENT_CONFIG_TARGETS.continue.yaml, 'utf8')
  assert.match(continueText, /name: demo\/two/)
  assert.match(continueText, /apiBase: http:\/\/127\.0\.0\.1:18080\/v1/)

  const kimi = readFileSync(AGENT_CONFIG_TARGETS.kimi.toml, 'utf8')
  assert.match(kimi, /\[providers\.orca-router\]/)
  assert.match(kimi, /base_url = "http:\/\/127\.0\.0\.1:18080\/v1"/)
  assert.match(kimi, /\[models\."demo\/two"\]/)

  const kilo = JSON.parse(readFileSync(AGENT_CONFIG_TARGETS.kilo.json, 'utf8'))
  assert.equal(kilo['openai-compatible'].baseUrl, 'http://127.0.0.1:18080/v1')
  assert.equal(kilo['openai-compatible'].model, 'demo/one')
  const cline = JSON.parse(readFileSync(AGENT_CONFIG_TARGETS.cline.state, 'utf8'))
  assert.equal(cline.openAiBaseUrl, 'http://127.0.0.1:18080')

  const piModels = JSON.parse(readFileSync(join(PI_AGENT_DIR, 'models.json'), 'utf8'))
  assert.deepEqual(piModels.providers['orca-router'].models.map((m) => m.id), ['demo/one', 'demo/two'])
  const piSettings = JSON.parse(readFileSync(join(PI_AGENT_DIR, 'settings.json'), 'utf8'))
  assert.equal(piSettings.defaultProvider, 'orca-router')

  const crush = JSON.parse(readFileSync(AGENT_CONFIG_TARGETS.crush.json, 'utf8'))
  assert.deepEqual(crush.providers['orca-router'].models.map((m) => m.id), ['demo/one', 'demo/two'])
  const droid = JSON.parse(readFileSync(AGENT_CONFIG_TARGETS.droid.json, 'utf8'))
  assert.equal(droid.customModels.length, 2)
  const openclaw = JSON.parse(readFileSync(AGENT_CONFIG_TARGETS.openclaw.json, 'utf8'))
  assert.equal(openclaw.models.providers['orca-router'].models.length, 2)
  assert.equal(openclaw.agents.defaults.model.primary, 'orca-router/demo/one')
  const omp = readFileSync(AGENT_CONFIG_TARGETS.ompModels.yaml, 'utf8')
  assert.match(omp, /type: openai-models-list/)
  const hermes = readFileSync(AGENT_CONFIG_TARGETS.hermes.yaml, 'utf8')
  assert.match(hermes, /name: orca-router/)
  assert.match(hermes, /"demo\/two": \{\}/)
  const jcode = readFileSync(AGENT_CONFIG_TARGETS.jcode.toml, 'utf8')
  assert.match(jcode, /\[providers\.orca-router\]/)

  // CodeBuddy's CustomModelsJSON feature reads a full models.json.
  const codebuddyModels = JSON.parse(readFileSync(AGENT_CONFIG_TARGETS.codebuddy.models, 'utf8'))
  assert.deepEqual(codebuddyModels.availableModels, ['demo/one', 'demo/two'])
  assert.equal(codebuddyModels.models[0].url, 'http://127.0.0.1:18080/v1')
  // Qwen Code's /model picker reads modelProviders.
  const qwen = JSON.parse(readFileSync(AGENT_CONFIG_TARGETS['qwen-code'].settings, 'utf8'))
  assert.deepEqual(qwen.modelProviders.openai.map((model) => model.id), ['demo/one', 'demo/two'])
  assert.equal(qwen.security.auth.selectedType, 'openai')
  assert.equal(qwen.model.name, 'demo/one')
  // Kilo's OpenCode-style provider block carries the full model list.
  const kiloGenerated = JSON.parse(readFileSync(KILO_CONFIG_FILE, 'utf8'))
  assert.deepEqual(Object.keys(kiloGenerated.provider['orca-router'].models), ['demo/one', 'demo/two'])
  const kiloUser = JSON.parse(readFileSync(AGENT_CONFIG_TARGETS.kiloConfig.json, 'utf8'))
  assert.ok(kiloUser.provider['orca-router'])

  restoreAgentConfigs()
  assert.equal(readFileSync(geminiEnv, 'utf8'), 'USER_SETTING=keep\n')
  assert.deepEqual(JSON.parse(readFileSync(geminiSettings, 'utf8')), { mcp: { servers: {} } })
  assert.equal(readFileSync(aider, 'utf8'), 'auto-commits: true\n')
  assert.equal(existsSync(AGENT_CONFIG_TARGETS.continue.yaml), false)
})

test('publishes Claude gateway env and a curated modelPicker into ~/.claude/settings.json and restores it', () => {
  const claude = AGENT_CONFIG_TARGETS.claude.settings
  mkdirSync(join(sandbox, '.claude'), { recursive: true })
  writeFileSync(claude, JSON.stringify({ hooks: { Stop: [] }, env: { ANTHROPIC_BASE_URL: 'https://old.example' } }, null, 2))
  writeAgentConfigs(null, { base: 'http://127.0.0.1:18080', token: 'orca-router', modelIds: ['demo/one', 'demo/two'] })
  const settings = JSON.parse(readFileSync(claude, 'utf8'))
  assert.deepEqual(settings.hooks, { Stop: [] })
  assert.equal(settings.env.ANTHROPIC_BASE_URL, 'http://127.0.0.1:18080')
  assert.equal(settings.env.ANTHROPIC_AUTH_TOKEN, 'orca-router')
  assert.equal(settings.env.CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY, '1')
  // 选择器由 modelPicker 逐项列出路由模型；旧的别名环境变量不再用来“伪造”选项，
  // 否则同一个模型会同时出现 Custom 行和 From gateway 行。
  assert.deepEqual(settings.modelPicker, {
    replaceBuiltInOptions: true,
    options: [{ model: 'demo/one', label: 'demo/one' }, { model: 'demo/two', label: 'demo/two' }]
  })
  assert.equal(settings.env.ANTHROPIC_DEFAULT_MODEL, 'demo/one')
  assert.equal(settings.env.ANTHROPIC_DEFAULT_SONNET_MODEL, 'demo/one')
  assert.equal(settings.env.ANTHROPIC_MODEL, undefined, 'ANTHROPIC_MODEL would add a duplicate Custom model row')
  assert.equal(settings.env.ANTHROPIC_DEFAULT_OPUS_MODEL_NAME, undefined)
  restoreAgentConfigs()
  assert.deepEqual(JSON.parse(readFileSync(claude, 'utf8')), { hooks: { Stop: [] }, env: { ANTHROPIC_BASE_URL: 'https://old.example' } })
})

test('removes alias model pins left by older versions from Claude settings', () => {
  const claude = AGENT_CONFIG_TARGETS.claude.settings
  mkdirSync(join(sandbox, '.claude'), { recursive: true })
  writeFileSync(claude, JSON.stringify({
    env: {
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:18080',
      ANTHROPIC_MODEL: 'old/model',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'old/model',
      ANTHROPIC_DEFAULT_OPUS_MODEL_NAME: 'Old Model',
      ANTHROPIC_DEFAULT_FABLE_MODEL_NAME: 'Old Model',
      KEEP_ME: 'yes'
    }
  }, null, 2))
  writeAgentConfigs(null, { base: 'http://127.0.0.1:18081', token: 'orca-router', modelIds: ['demo/new'] })
  const settings = JSON.parse(readFileSync(claude, 'utf8'))
  assert.equal(settings.env.KEEP_ME, 'yes')
  assert.equal(settings.env.ANTHROPIC_MODEL, undefined)
  assert.equal(settings.env.ANTHROPIC_DEFAULT_OPUS_MODEL_NAME, undefined)
  assert.equal(settings.env.ANTHROPIC_DEFAULT_FABLE_MODEL_NAME, undefined)
  assert.equal(settings.env.ANTHROPIC_DEFAULT_OPUS_MODEL, 'demo/new')
  assert.deepEqual(settings.modelPicker.options, [{ model: 'demo/new', label: 'demo/new' }])
  restoreAgentConfigs()
  assert.equal(JSON.parse(readFileSync(claude, 'utf8')).env.ANTHROPIC_MODEL, 'old/model')
})

test('a changed model list refreshes the published config in place', () => {
  const aider = AGENT_CONFIG_TARGETS.aider.yaml
  writeAgentConfigs(null, { base: 'http://127.0.0.1:18080', token: 't', modelIds: ['demo/old'] })
  assert.match(readFileSync(aider, 'utf8'), /model: openai\/demo\/old/)
  writeAgentConfigs(null, { base: 'http://127.0.0.1:18080', token: 't', modelIds: ['demo/new'] })
  const text = readFileSync(aider, 'utf8')
  assert.doesNotMatch(text, /demo\/old/)
  assert.match(text, /model: openai\/demo\/new/)
  restoreAgentConfigs()
})

test('drops a stale Claude gateway model cache so newly added models are discovered', () => {
  const cacheDir = join(sandbox, '.claude', 'cache')
  const cacheFile = join(cacheDir, 'gateway-models.json')
  mkdirSync(cacheDir, { recursive: true })
  writeFileSync(cacheFile, JSON.stringify({
    baseUrl: 'http://127.0.0.1:18080',
    fetchedAt: Date.UTC(2026, 11, 18),
    models: [{ id: syntheticModelId('demo/one'), display_name: 'demo/one' }]
  }))

  // 模型列表没有变化时保留缓存，避免每次保存配置都让 Claude 重新拉取模型列表。
  writeAgentConfigs(null, { base: 'http://127.0.0.1:18080', token: 'orca-router', modelIds: ['demo/one'] })
  assert.equal(existsSync(cacheFile), true)

  // 网关地址变化（例如换端口）也要让旧缓存失效。
  writeAgentConfigs(null, { base: 'http://127.0.0.1:18081', token: 'orca-router', modelIds: ['demo/one'] })
  assert.equal(existsSync(cacheFile), false)

  writeFileSync(cacheFile, JSON.stringify({
    baseUrl: 'http://127.0.0.1:18080',
    fetchedAt: Date.UTC(2026, 11, 18),
    models: [{ id: syntheticModelId('demo/one'), display_name: 'demo/one' }]
  }))

  // 新增模型后缓存与网关目录不一致：删掉缓存，下次 Claude 会话会重新请求 /v1/models。
  writeAgentConfigs(null, { base: 'http://127.0.0.1:18080', token: 'orca-router', modelIds: ['demo/one', 'demo/two'] })
  assert.equal(existsSync(cacheFile), false)

  // 旧版本缓存没写 display_name 时，用合成 id 解码后同样能判定一致。
  writeFileSync(cacheFile, JSON.stringify({
    baseUrl: 'http://127.0.0.1:18080',
    fetchedAt: Date.UTC(2026, 11, 18),
    models: [{ id: syntheticModelId('demo/one') }, { id: syntheticModelId('demo/two') }]
  }))
  writeAgentConfigs(null, { base: 'http://127.0.0.1:18080', token: 'orca-router', modelIds: ['demo/one', 'demo/two'] })
  assert.equal(existsSync(cacheFile), true)
  restoreAgentConfigs()
})
