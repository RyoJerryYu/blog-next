import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parseYamlSubset } from './parse-yaml.js'

/**
 * Rules live in <session cwd>/.dsh/rules.yaml (checked on every call, so edits
 * take effect immediately). The supported subset is enough for the gh command
 * whitelist in this repo:
 *
 *   rules:
 *     - id: optional
 *       match:
 *         tools: [bash, pwsh]          # tool-name globs
 *         params: { command: "..." }   # top-level tool argument globs
 *         argv:
 *           command: "gh"              # simple-command word
 *           args: ["pr", "merge"]      # every pattern must hit an argument
 *           anyArg: ["--help"]         # any argument may hit
 *       action: allow | ask | deny
 *       reason: "..."
 *       enabled: false                 # optional
 *
 * Patterns use * and ?. A leading ! negates a pattern in args/anyArg/params.
 * Rules are evaluated in file order; the first matching rule wins.
 */

export const name = 'gh-access-policy'
export const inject = ['tools']

const RULES_PATH = join('.dsh', 'rules.yaml')
const GH_WORD = 'gh'
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'mksh', 'ash'])
const WRAPPERS = new Set([
  'env', 'sudo', 'doas', 'nohup', 'nice', 'ionice', 'time',
  'command', 'builtin', 'exec', 'timeout', 'xargs',
])

const patternCache = new Map()
let ruleCache = { path: null, mtimeMs: 0, rules: null, error: null }

function globToRegExp(pattern) {
  let source = '^'
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]
    if (ch === '*') source += '.*'
    else if (ch === '?') source += '.'
    else if (ch === '\\' && i + 1 < pattern.length) {
      const next = pattern[i + 1]
      source += next.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      i += 1
    } else source += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`${source}$`)
}

function globMatch(value, pattern) {
  let re = patternCache.get(pattern)
  if (re === undefined) {
    re = globToRegExp(pattern)
    patternCache.set(pattern, re)
  }
  return re.test(value)
}

function patternsOf(value) {
  if (value === undefined) return undefined
  return Array.isArray(value) ? value.map(String) : [String(value)]
}

function matchesAnyPattern(value, patterns) {
  return (patterns ?? []).some(pattern => {
    const p = String(pattern)
    if (p.startsWith('!')) return !globMatch(value, p.slice(1))
    return globMatch(value, p)
  })
}

function matchesArgPatterns(patterns, args) {
  for (const raw of patterns ?? []) {
    const pattern = String(raw)
    if (pattern.startsWith('!')) {
      const negated = pattern.slice(1)
      if (args.some(arg => globMatch(arg, negated))) return false
    } else if (!args.some(arg => globMatch(arg, pattern))) {
      return false
    }
  }
  return true
}

function matchesAnyArgPatterns(patterns, args) {
  const list = (patterns ?? []).map(String)
  const negatives = list.filter(p => p.startsWith('!')).map(p => p.slice(1))
  if (negatives.some(p => args.some(arg => globMatch(arg, p)))) return false
  const positives = list.filter(p => !p.startsWith('!'))
  if (positives.length === 0) return true
  return positives.some(p => args.some(arg => globMatch(arg, p)))
}

function scalarValues(value, out) {
  if (value === null || value === undefined) return
  if (Array.isArray(value)) {
    for (const item of value) scalarValues(item, out)
    return
  }
  if (typeof value === 'object') {
    for (const item of Object.values(value)) scalarValues(item, out)
    return
  }
  out.push(String(value))
}

function matchesParams(params, args) {
  if (params === undefined) return true
  if (params === null || typeof params !== 'object') return false
  for (const [key, spec] of Object.entries(params)) {
    if (!args || typeof args !== 'object' || !(key in args)) return false
    const values = []
    scalarValues(args[key], values)
    if (values.length === 0) return false
    const patterns = patternsOf(spec)
    const negatives = patterns.filter(p => p.startsWith('!')).map(p => p.slice(1))
    if (negatives.some(p => values.some(value => globMatch(value, p)))) return false
    const positives = patterns.filter(p => !p.startsWith('!'))
    if (positives.length > 0 && !positives.some(p => values.some(value => globMatch(value, p)))) {
      return false
    }
  }
  return true
}

function executableOf(token) {
  return token.split(/[\\/]/).pop()
}

function shellSegments(command) {
  const segments = []
  let tokens = []
  let current = ''
  let started = false
  let quote = null
  let i = 0

  const pushToken = () => {
    if (started) {
      tokens.push(current)
      current = ''
      started = false
    }
  }
  const pushSegment = () => {
    pushToken()
    if (tokens.length > 0) {
      segments.push(tokens)
      tokens = []
    }
  }

  while (i < command.length) {
    const ch = command[i]
    if (quote !== null) {
      if (quote === '"' && ch === '\\' && i + 1 < command.length) {
        current += command[i + 1]
        started = true
        i += 2
        continue
      }
      if (ch === quote) {
        quote = null
        i += 1
        continue
      }
      current += ch
      started = true
      i += 1
      continue
    }

    if (ch === "'" || ch === '"') {
      quote = ch
      started = true
      i += 1
      continue
    }
    if (ch === '\\') {
      if (i + 1 < command.length) {
        current += command[i + 1]
        started = true
        i += 2
      } else {
        i += 1
      }
      continue
    }
    if (ch === '#' && !started) {
      while (i < command.length && command[i] !== '\n') i += 1
      continue
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      pushToken()
      i += 1
      continue
    }
    if (ch === '\n' || ch === ';' || ch === '|') {
      pushSegment()
      if (ch === '|' && (command[i + 1] === '|' || command[i + 1] === '&')) i += 2
      else if (ch === ';' && command[i + 1] === ';') i += 2
      else i += 1
      continue
    }
    if (ch === '&' && command[i + 1] === '&') {
      pushSegment()
      i += 2
      continue
    }
    current += ch
    started = true
    i += 1
  }
  pushSegment()
  return segments
}

function extractSubstitutions(input) {
  const out = []
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]
    if (ch === '`') {
      const end = input.indexOf('`', i + 1)
      if (end === -1) break
      out.push(input.slice(i + 1, end))
      i = end
      continue
    }
    if (ch === '$' && input[i + 1] === '(') {
      let depth = 1
      let j = i + 2
      for (; j < input.length; j += 1) {
        if (input[j] === '\\') {
          j += 1
          continue
        }
        if (input[j] === '(') depth += 1
        else if (input[j] === ')') {
          depth -= 1
          if (depth === 0) break
        }
      }
      if (depth === 0) {
        out.push(input.slice(i + 2, j))
        i = j
      }
    }
  }
  return out
}

function collectCommands(input, out, depth = 0) {
  if (typeof input !== 'string' || depth > 4) return

  for (const inner of extractSubstitutions(input)) {
    collectCommands(inner, out, depth + 1)
  }

  for (const tokens of shellSegments(input)) {
    let i = 0
    while (i < tokens.length && ENV_ASSIGNMENT.test(tokens[i])) i += 1
    if (i >= tokens.length) continue

    const command = executableOf(tokens[i])
    const rest = tokens.slice(i + 1)
    out.push({ command, args: rest })

    if (SHELLS.has(command)) {
      for (let j = 0; j < rest.length; j += 1) {
        const token = rest[j]
        if (token === '-c' || /^-[A-Za-z]*c[A-Za-z]*$/.test(token)) {
          collectCommands(rest[j + 1], out, depth + 1)
          break
        }
      }
    } else if (command === 'eval') {
      collectCommands(rest.join(' '), out, depth + 1)
    } else if (WRAPPERS.has(command)) {
      for (let j = 0; j < rest.length; j += 1) {
        if (executableOf(rest[j]) === GH_WORD) {
          out.push({ command: GH_WORD, args: rest.slice(j + 1) })
          break
        }
      }
    }
  }
}

function extractCommands(command) {
  const out = []
  collectCommands(command, out)
  return out
}

function normalizeRules(document) {
  if (!document || typeof document !== 'object' || !Array.isArray(document.rules)) {
    throw new Error('顶层必须是 rules 数组')
  }
  const rules = []
  for (const [index, raw] of document.rules.entries()) {
    if (!raw || typeof raw !== 'object' || raw.enabled === false) continue
    if (!['allow', 'ask', 'deny'].includes(raw.action)) continue
    const match = raw.match && typeof raw.match === 'object' ? raw.match : {}
    if (Object.keys(match).some(key => !['tools', 'params', 'argv'].includes(key))) continue
    if (match.argv !== undefined) {
      if (!match.argv || typeof match.argv !== 'object') continue
      if (Object.keys(match.argv).some(key => !['command', 'args', 'anyArg'].includes(key))) continue
    }
    const reason = typeof raw.reason === 'string' && raw.reason.trim() !== ''
      ? raw.reason
      : `规则 #${index + 1} 未提供 reason`
    rules.push({
      id: raw.id,
      action: raw.action,
      reason,
      match,
    })
  }
  return rules
}

function loadRules(rulesPath) {
  let mtimeMs
  try {
    mtimeMs = statSync(rulesPath).mtimeMs
  } catch (error) {
    ruleCache = { path: rulesPath, mtimeMs: 0, rules: null, error: `找不到 ${rulesPath}` }
    return ruleCache
  }
  if (ruleCache.path === rulesPath && ruleCache.mtimeMs === mtimeMs) return ruleCache
  try {
    const document = parseYamlSubset(readFileSync(rulesPath, 'utf8'))
    ruleCache = { path: rulesPath, mtimeMs, rules: normalizeRules(document), error: null }
  } catch (error) {
    ruleCache = {
      path: rulesPath,
      mtimeMs,
      rules: null,
      error: error instanceof Error ? error.message : String(error),
    }
  }
  return ruleCache
}

function matchesTools(ruleTools, toolName) {
  if (ruleTools === undefined) return true
  return patternsOf(ruleTools).some(pattern => globMatch(toolName, pattern))
}

function matchesArgv(argv, candidates) {
  if (argv === undefined) return true
  const commandPatterns = patternsOf(argv.command)
  const argsPatterns = patternsOf(argv.args)
  const anyArgPatterns = patternsOf(argv.anyArg)
  if (commandPatterns === undefined && argsPatterns === undefined && anyArgPatterns === undefined) return false

  return candidates.some(({ command, args }) => {
    if (commandPatterns !== undefined && !commandPatterns.some(pattern => globMatch(command, pattern))) {
      return false
    }
    if (argsPatterns !== undefined && !matchesArgPatterns(argsPatterns, args)) return false
    if (anyArgPatterns !== undefined && !matchesAnyArgPatterns(anyArgPatterns, args)) return false
    return true
  })
}

function matchRule(rule, exec, candidates) {
  const { match } = rule
  if (!matchesTools(match.tools, exec.name)) return false
  if (!matchesParams(match.params, exec.arguments)) return false
  if (!matchesArgv(match.argv, candidates)) return false
  return true
}

export function apply(ctx) {
  const callCommands = new Map()

  ctx.on(
    'tools/pre-execute',
    async (exec, next) => {
      if (exec.name !== 'bash' && exec.name !== 'pwsh') return next()
      const command = exec.arguments && exec.arguments.command
      if (typeof command !== 'string' || command.trim() === '') return next()

      const cwd = exec.agent?.session?.header?.cwd ?? process.cwd()
      const rulesPath = join(cwd, RULES_PATH)
      const loaded = loadRules(rulesPath)
      const candidates = extractCommands(command)

      if (loaded.rules === null) {
        const mentionsGh = candidates.some(candidate => candidate.command === GH_WORD)
        if (!mentionsGh) return next()
        return {
          kind: 'ask',
          reason: `无法执行 gh 策略（${loaded.error}），请修复 ${RULES_PATH} 后重试`,
        }
      }

      const rule = loaded.rules.find(candidateRule => matchRule(candidateRule, exec, candidates))
      if (rule === undefined) return next()

      const isGhCall = candidates.some(candidate => candidate.command === GH_WORD)
      if (isGhCall) {
        if (callCommands.size > 500) {
          const oldest = callCommands.keys().next().value
          if (oldest !== undefined) callCommands.delete(oldest)
        }
        callCommands.set(String(exec.callId), true)
      }

      if (rule.action === 'allow') return next()
      if (rule.action === 'deny') {
        return { kind: 'deny', reason: rule.reason }
      }
      return { kind: 'ask', reason: rule.reason }
    },
    { prepend: true },
  )

  ctx.on(
    'approval/request',
    async (req, next) => {
      if (req.toolName !== 'bash' && req.toolName !== 'pwsh') return next()
      if (req.callId === undefined) return next()
      if (typeof req.reason !== 'string' || !req.reason.startsWith('escalate sandbox to ')) return next()
      if (!callCommands.has(String(req.callId))) return next()
      return 'allowed-once'
    },
    { prepend: true },
  )

  ctx.on('tools/result', (exec) => {
    callCommands.delete(String(exec.callId))
  })
}
