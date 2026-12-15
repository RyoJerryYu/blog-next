/**
 * A tiny YAML subset parser for the rules file.
 *
 * Supports block mappings/sequences, flow mappings/sequences, quoted and plain
 * scalars, booleans, null, numbers, and # comments. It intentionally rejects
 * YAML features the rules file does not use rather than guessing.
 */

function stripComment(line) {
  let quote = null
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (quote !== null) {
      if (quote === '"' && ch === '\\') {
        i += 1
        continue
      }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i)
  }
  return line
}

function splitKeyValue(text) {
  let quote = null
  let depth = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote !== null) {
      if (quote === '"' && ch === '\\') {
        i += 1
        continue
      }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '[' || ch === '{') {
      depth += 1
      continue
    }
    if (ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1)
      continue
    }
    if (ch === ':' && depth === 0 && (i + 1 === text.length || /\s/.test(text[i + 1]))) {
      const key = text.slice(0, i).trim()
      if (key !== '') return [key, text.slice(i + 1).trim()]
    }
  }
  return null
}

function skipWhitespace(text, index) {
  let i = index
  while (i < text.length && /\s/.test(text[i])) i += 1
  return i
}

function parseQuoted(text, start) {
  const quote = text[start]
  if (quote === '"') {
    let i = start + 1
    while (i < text.length) {
      if (text[i] === '\\') {
        i += 2
        continue
      }
      if (text[i] === '"') {
        const raw = text.slice(start, i + 1)
        return { value: JSON.parse(raw), end: i + 1 }
      }
      i += 1
    }
    throw new Error('双引号字符串未闭合')
  }
  let i = start + 1
  let value = ''
  while (i < text.length) {
    if (text[i] === "'") {
      if (text[i + 1] === "'") {
        value += "'"
        i += 2
        continue
      }
      return { value, end: i + 1 }
    }
    value += text[i]
    i += 1
  }
  throw new Error('单引号字符串未闭合')
}

function parsePlainScalar(text) {
  const value = text.trim()
  if (value === 'true') return true
  if (value === 'false') return false
  if (value === 'null' || value === '~') return null
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return Number(value)
  return value
}

function parseScalar(text) {
  const value = text.trim()
  if (value === '') return ''
  if (value.startsWith('"') || value.startsWith("'")) {
    const parsed = parseQuoted(value, 0)
    if (value.slice(parsed.end).trim() !== '') throw new Error('引号后有多余内容')
    return parsed.value
  }
  return parsePlainScalar(value)
}

function parseFlowValue(text, start) {
  const i = skipWhitespace(text, start)
  const ch = text[i]
  if (ch === '{') return parseFlowMap(text, i)
  if (ch === '[') return parseFlowArray(text, i)
  if (ch === '"' || ch === "'") return parseQuoted(text, i)
  let j = i
  while (j < text.length && !',}]'.includes(text[j])) j += 1
  return { value: parsePlainScalar(text.slice(i, j)), end: j }
}

function parseFlowMap(text, start) {
  const result = {}
  let i = skipWhitespace(text, start + 1)
  if (text[i] === '}') return { value: result, end: i + 1 }
  while (i < text.length) {
    i = skipWhitespace(text, i)
    let key
    if (text[i] === '"' || text[i] === "'") {
      const parsedKey = parseQuoted(text, i)
      key = parsedKey.value
      i = parsedKey.end
    } else {
      let j = i
      while (j < text.length && text[j] !== ':' && !',}]'.includes(text[j])) j += 1
      key = text.slice(i, j).trim()
      i = j
    }
    i = skipWhitespace(text, i)
    if (text[i] !== ':') throw new Error(`flow map 缺少冒号：${key}`)
    i += 1
    const parsed = parseFlowValue(text, i)
    result[key] = parsed.value
    i = skipWhitespace(text, parsed.end)
    if (text[i] === ',') {
      i += 1
      continue
    }
    if (text[i] === '}') return { value: result, end: i + 1 }
    throw new Error('flow map 语法错误')
  }
  throw new Error('flow map 未闭合')
}

function parseFlowArray(text, start) {
  const result = []
  let i = skipWhitespace(text, start + 1)
  if (text[i] === ']') return { value: result, end: i + 1 }
  while (i < text.length) {
    const parsed = parseFlowValue(text, i)
    result.push(parsed.value)
    i = skipWhitespace(text, parsed.end)
    if (text[i] === ',') {
      i += 1
      continue
    }
    if (text[i] === ']') return { value: result, end: i + 1 }
    throw new Error('flow array 语法错误')
  }
  throw new Error('flow array 未闭合')
}

function parseInlineValue(text) {
  const value = text.trim()
  if (value.startsWith('{') || value.startsWith('[')) {
    const parsed = parseFlowValue(value, 0)
    if (value.slice(parsed.end).trim() !== '') throw new Error('flow 值后有多余内容')
    return parsed.value
  }
  return parseScalar(value)
}

function parseLines(text) {
  const tokens = []
  const rawLines = text.replace(/\r\n?/g, '\n').split('\n')
  for (let index = 0; index < rawLines.length; index += 1) {
    const raw = stripComment(rawLines[index]).replace(/\s+$/, '')
    if (raw.trim() === '') continue
    if (raw.includes('\t')) throw new Error(`第 ${index + 1} 行包含制表符缩进`)
    const indent = raw.match(/^ */)[0].length
    tokens.push({ indent, text: raw.slice(indent), line: index + 1 })
  }
  return tokens
}

export function parseYamlSubset(text) {
  const tokens = parseLines(text)
  let position = 0

  function parseMappingInto(target, indent) {
    while (position < tokens.length) {
      const token = tokens[position]
      if (token.indent < indent) break
      if (token.indent > indent) throw new Error(`第 ${token.line} 行缩进错误`)
      if (token.text === '-' || token.text.startsWith('- ')) break
      const pair = splitKeyValue(token.text)
      if (pair === null) throw new Error(`第 ${token.line} 行不是 key: value`)
      position += 1
      const [key, rawValue] = pair
      if (rawValue === '') {
        if (position < tokens.length && tokens[position].indent > indent) {
          target[key] = parseNode(tokens[position].indent)
        } else {
          target[key] = null
        }
      } else {
        target[key] = parseInlineValue(rawValue)
      }
    }
  }

  function parseSequence(indent) {
    const result = []
    while (position < tokens.length) {
      const token = tokens[position]
      if (token.indent < indent) break
      if (token.indent > indent) throw new Error(`第 ${token.line} 行缩进错误`)
      if (!(token.text === '-' || token.text.startsWith('- '))) break
      const rest = token.text === '-' ? '' : token.text.slice(2).trim()
      position += 1
      if (rest === '') {
        if (position < tokens.length && tokens[position].indent > indent) {
          result.push(parseNode(tokens[position].indent))
        } else {
          result.push(null)
        }
        continue
      }
      const pair = splitKeyValue(rest)
      if (pair === null) {
        result.push(parseInlineValue(rest))
        continue
      }
      const item = {}
      const [key, rawValue] = pair
      if (rawValue === '') {
        if (position < tokens.length && tokens[position].indent > indent) {
          item[key] = parseNode(tokens[position].indent)
        } else {
          item[key] = null
        }
      } else {
        item[key] = parseInlineValue(rawValue)
      }
      if (position < tokens.length && tokens[position].indent > indent) {
        parseMappingInto(item, tokens[position].indent)
      }
      result.push(item)
    }
    return result
  }

  function parseNode(indent) {
    const token = tokens[position]
    if (token.indent !== indent) throw new Error(`第 ${token.line} 行缩进错误`)
    if (token.text === '-' || token.text.startsWith('- ')) return parseSequence(indent)
    if (splitKeyValue(token.text) !== null) {
      const result = {}
      parseMappingInto(result, indent)
      return result
    }
    position += 1
    return parseInlineValue(token.text)
  }

  if (tokens.length === 0) return null
  const rootIndent = tokens[0].indent
  if (rootIndent !== 0) throw new Error(`顶层缩进必须为 0（第 ${tokens[0].line} 行）`)
  const result = parseNode(0)
  if (position < tokens.length) throw new Error(`第 ${tokens[position].line} 行有无法解析的内容`)
  return result
}
