// MADEE's step debugger, the instrumenting half. Project scripts are rewritten so every statement first reports
// its file, line, call depth and the values of the variables in scope; the sandboxed preview runs that code and
// streams the trace to MADEE, which steps through it (over, into, out, back) like a paused program. Recording
// instead of pausing keeps the sandbox simple: no eval, no blocking, and stepping backwards comes for free.
import { parser } from '@lezer/javascript'

const OWNERS = new Set(['Script', 'Block', 'ForStatement', 'FunctionDeclaration', 'FunctionExpression', 'ArrowFunction', 'MethodDeclaration', 'CatchClause'])
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunction', 'MethodDeclaration'])
const BODY_PARENTS = new Set(['IfStatement', 'ForStatement', 'WhileStatement', 'DoStatement', 'WithStatement'])
const SKIP = new Set(['FunctionDeclaration', 'ClassDeclaration', 'ImportDeclaration'])
const isStatement = n => (n.name.endsWith('Statement') || n.name === 'VariableDeclaration' || n.name === 'ExportDeclaration') && !SKIP.has(n.name) &&
  !(n.name === 'ExportDeclaration' && (n.getChild('FunctionDeclaration') || n.getChild('ClassDeclaration') || !n.getChild('VariableDeclaration')))
const key = n => n.from + ':' + n.to + ':' + n.name

/**
 * Rewrites `code` so each statement calls __s(file, line, scope, watch) before it runs and each function keeps a
 * call stack through __e/__x. `offset` adds to line numbers (scripts inside HTML). Returns the code unchanged when
 * it does not parse, so a half-typed file still runs.
 */
export function instrument(code, file = 0, offset = 0, watches = []) {
  const tree = parser.parse(code)
  let broken = false
  tree.iterate({ enter: n => { if (n.type.isError) broken = true } })
  if (broken) return { code, ok: false }
  const lineAt = (() => { const starts = [0]; for (let i = 0; i < code.length; i++) if (code[i] === '\n') starts.push(i + 1); return pos => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; starts[m] <= pos ? (lo = m) : (hi = m - 1) } return lo + 1 + offset } })()
  // Names each scope declares: let/const/var, parameters, catch bindings; a function's own name binds outside it.
  const names = new Map()
  const ownerOf = n => { for (let p = n.parent; p; p = p.parent) if (OWNERS.has(p.name)) return p; return null }
  tree.iterate({ enter: ref => {
    if (ref.name !== 'VariableDefinition') return
    const n = ref.node
    let owner = ownerOf(n)
    if (owner && (n.parent.name === 'FunctionDeclaration' || n.parent.name === 'ClassDeclaration')) owner = ownerOf(owner)
    const name = code.slice(n.from, n.to)
    if (!owner || name.startsWith('__')) return
    const k = key(owner)
    names.set(k, [...new Set([...(names.get(k) || []), name])])
  } })
  const watch = watches.length ? `,()=>[${watches.map(w => `__t(()=>(${w}))`).join(',')}]` : ''
  const edits = [] // { pos, text, close, depth }
  const depthOf = n => { let d = 0; for (let p = n.parent; p; p = p.parent) d++; return d }
  tree.iterate({ enter: ref => {
    const n = ref.node
    if (FUNCTIONS.has(n.name)) {
      const body = n.lastChild
      if (body?.name !== 'Block') return
      const own = n.getChild('VariableDefinition') || n.getChild('PropertyDefinition')
      const assigned = n.parent?.name === 'VariableDeclaration' ? n.prevSibling?.prevSibling : n.parent?.name === 'Property' ? n.parent.firstChild : null
      const label = own ? code.slice(own.from, own.to) : assigned ? code.slice(assigned.from, assigned.to) : '(anonymous)'
      const d = depthOf(body)
      edits.push({ pos: body.from + 1, text: `__e(${JSON.stringify(label.slice(0, 40))},${file},${lineAt(n.from)});try{`, close: false, depth: d })
      edits.push({ pos: body.to - 1, text: '}finally{__x()}', close: true, depth: d })
      return
    }
    if (!isStatement(n)) return
    const parent = n.parent?.name
    const wrap = BODY_PARENTS.has(parent)
    if (!wrap && parent !== 'Script' && parent !== 'Block') return
    const visible = []
    for (let p = n.parent; p; p = p.parent) if (OWNERS.has(p.name)) visible.push(...(names.get(key(p)) || []))
    const vars = [...new Set(visible)].slice(0, 40).map(v => `try{D.${v}=${v}}catch(_){}`).join('')
    const d = depthOf(n)
    edits.push({ pos: n.from, text: `${wrap ? '{' : ''}__s(${file},${lineAt(n.from)},D=>{${vars}}${watch});`, close: false, depth: d })
    if (wrap) edits.push({ pos: n.to, text: '}', close: true, depth: d })
  } })
  edits.sort((a, b) => a.pos - b.pos || (a.close === b.close ? (a.close ? b.depth - a.depth : a.depth - b.depth) : a.close ? -1 : 1))
  let out = ''
  let at = 0
  for (const e of edits) { out += code.slice(at, e.pos) + e.text; at = e.pos }
  return { code: out + code.slice(at), ok: true }
}

/** True when `expr` parses as one JavaScript expression (watch expressions are compiled into the program). */
export const validExpression = expr => {
  let bad = false
  parser.parse(`(${expr})`).iterate({ enter: n => { if (n.type.isError) bad = true } })
  return !bad && !/[;{}]/.test(expr.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, ''))
}

/** The recorder that runs inside the preview before the project's scripts. */
export const RUNTIME = `<script>(()=>{const MAX=20000;let n=0,buf=[],timer=0;const stack=[{name:'(script)',f:-1,l:0}];
const v=(x,d=0)=>{try{if(x===null)return'null';const t=typeof x;if(t==='string')return JSON.stringify(x.length>80?x.slice(0,80)+'…':x);if(t==='number'||t==='boolean'||t==='undefined'||t==='bigint')return String(x);if(t==='symbol')return x.toString();if(t==='function')return'ƒ '+(x.name||'anonymous')+'()';
if(x instanceof Element)return'<'+x.tagName.toLowerCase()+(x.id?'#'+x.id:'')+'>';if(x instanceof Error)return x.name+': '+x.message;if(d>1)return Array.isArray(x)?'Array('+x.length+')':'{…}';
if(Array.isArray(x))return'['+x.slice(0,8).map(y=>v(y,d+1)).join(', ')+(x.length>8?', … '+x.length+' items':'')+']';const c=x.constructor&&x.constructor!==Object?x.constructor.name+' ':'';const k=Object.keys(x);return c+'{'+k.slice(0,6).map(y=>y+': '+v(x[y],d+1)).join(', ')+(k.length>6?', …':'')+'}'}catch(e){return'?'}};
const flush=()=>{timer=0;if(buf.length)parent.postMessage({madee:'trace',steps:buf,full:n>=MAX},'*');buf=[]};
globalThis.__t=f=>{try{return v(f())}catch(e){return'⚠ '+e.message}};
globalThis.__e=(name,f,l)=>{stack.push({name,f,l})};globalThis.__x=()=>{if(stack.length>1)stack.pop()};
globalThis.__s=(f,l,scope,w)=>{if(n>=MAX)return;n++;const top=stack[stack.length-1];top.f=f;top.l=l;const D={};try{scope(D)}catch(_){}const vars={};for(const k in D)vars[k]=v(D[k]);
buf.push({f,l,d:stack.length,stack:stack.map(s=>({name:s.name,f:s.f,l:s.l})).reverse(),vars,watch:w?w():[]});if(n>=MAX||buf.length>=500)flush();else if(!timer)timer=setTimeout(flush,30)}})()</script>`
