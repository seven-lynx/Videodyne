// A tiny BrightScript evaluator, for the handful of lines a numeric guard is written in.
//
// Nothing in `npm test` runs the Roku channel: `test/roku-client.test.js` reads `roku/source/*.brs` as
// text, and a text match cannot tell a guard from a guard-shaped comment. The tick's fault was a
// comparison against a Video field that answers `invalid` before the node has a stream, so what has to
// be executed is the arithmetic that decides it - and that arithmetic is three small functions and no
// SceneGraph at all.
//
// The subset is deliberately narrow, and it throws on anything else rather than skipping it: `if ... then
// return x` and any other single statement after `then`, `if ... then` blocks with `end if`, the `else` and
// `else if` chain that shares one `end if`, `while ... end while`, `for each x in list ... end for`, `return`,
// `x = expr`, `or`, `and`, `not`, the six comparison operators, `+ - * /`, parentheses, numbers, strings, `[]`
// as an empty array literal, `invalid`, `true`, `false`,
// `type()`, members and method calls (`section.Read(name)`), an index (`obj[name]`, the shape `fieldOf()`
// reads a key with), the string methods a value carries, the
// scope's own `Len`, `Left`, `Right`, `Mid`, `Instr`, `LCase`, `UCase`, `Int` and `Val`, and calls to the
// functions loaded here. A rewrite into anything wider fails the test loudly, which is what keeps this
// from quietly proving nothing.
//
// A number literal is never the only way to reach a list in the code that broke a build: the guide's plate
// pick reads `widths` as an roArray, and the array it is handed is built by `layoutPlateWalk()`, which
// pushes one width per channel. The literal is here so that a case can hand the real function a list
// instead of a number standing in for one.
//
// Three BrightScript rules are modelled because the faults were three of them:
//   - `invalid = 0` and `invalid = invalid` are comparisons, not errors;
//   - `<`, `>`, `<=` and `>=` against `invalid` throw the platform's Type Mismatch, which is the
//     exception a tick caught and printed once a second;
//   - `Len()` takes a string. Handed an roArray it throws Type Mismatch on the box - build 51's guide
//     said `Videodyne could not draw a frame: Type Mismatch.` from `Len(widths)` - so it throws here too,
//     and a string's own `.Len()` is the only other door. An array answers `.Count()`.

const INVALID = null;

const KEYWORDS = new Set(['if', 'then', 'return', 'end', 'and', 'or', 'not', 'invalid', 'true', 'false']);

function stripComments(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
      continue;
    }
    if (c === "'") {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    out += c;
  }
  return out;
}

function tokenize(source) {
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') {
      i++;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < source.length && /[0-9.]/.test(source[j])) j++;
      tokens.push({ kind: 'num', text: source.slice(i, j), value: Number(source.slice(i, j)) });
      i = j;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let text = '';
      while (j < source.length && source[j] !== '"') text += source[j++];
      if (j >= source.length) throw new SyntaxError('unterminated string literal');
      tokens.push({ kind: 'str', text: `"${text}"`, value: text });
      i = j + 1;
      continue;
    }
    // A bracket is a bracket in every expression: after a value it indexes, after an operator it opens
    // an array literal. The parser is what tells the two apart, so the tokenizer keeps one token for it.
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < source.length && /[A-Za-z0-9_]/.test(source[j])) j++;
      const word = source.slice(i, j);
      tokens.push({ kind: 'id', text: word, value: word });
      i = j;
      continue;
    }
    const pair = source.slice(i, i + 2);
    if (pair === '<=' || pair === '>=' || pair === '<>') {
      tokens.push({ kind: 'op', text: pair, value: pair });
      i += 2;
      continue;
    }
    if ('=<>+-*/(),.[]'.includes(c)) {
      tokens.push({ kind: 'op', text: c, value: c });
      i++;
      continue;
    }
    throw new SyntaxError(`unsupported character ${JSON.stringify(c)} at ${i}`);
  }
  return tokens;
}

/** An expression parser: returns { parse(tokens) } that consumes every token it is given. */
function expression(tokens) {
  let at = 0;
  const peek = () => tokens[at];
  const take = () => tokens[at++];
  const isOp = (text) => peek() && peek().kind === 'op' && peek().value === text;
  const isWord = (text) => peek() && peek().kind === 'id' && peek().value === text;

  // An atom, then whatever the postfix operators make of it: `section.Read(name)` is a member of `section`
  // called with one argument, and the registry read in api.brs is only runnable with member calls.
  function primary() {
    const token = take();
    if (!token) throw new SyntaxError('expression ended early');
    let node;
    if (token.kind === 'num') node = { kind: 'num', value: token.value };
    else if (token.kind === 'str') node = { kind: 'str', value: token.value };
    else if (token.kind === 'op' && token.value === '(') {
      node = comparison();
      expect(')');
    } else if (token.kind === 'op' && token.value === '[') {
      // `[]` is the empty array literal; a list of values is built with `.Push()`, which is the only way
      // the code in this tree builds one, so a literal with members would be a shape nothing here writes.
      expect(']');
      node = { kind: 'array' };
    } else if (token.kind === 'op' && token.value === '-') node = { kind: 'neg', of: primary() };
    else if (token.kind !== 'id') throw new SyntaxError(`unexpected ${JSON.stringify(token.text)} in an expression`);
    else {
      const word = token.value.toLowerCase();
      if (word === 'invalid') node = { kind: 'invalid' };
      else if (word === 'true') node = { kind: 'bool', value: true };
      else if (word === 'false') node = { kind: 'bool', value: false };
      else if (word === 'not') node = { kind: 'not', of: primary() };
      else if (word === 'type') {
        expect('(');
        const of = comparison();
        expect(')');
        node = { kind: 'type', of };
      } else node = { kind: 'var', name: token.value };
    }
    return postfix(node);
  }

  function postfix(node) {
    for (;;) {
      if (isOp('.')) {
        take();
        const name = take();
        if (!name || name.kind !== 'id') throw new SyntaxError('a member read has no name');
        node = { kind: 'member', of: node, name: name.value };
        continue;
      }
      if (isOp('[')) {
        take();
        const of = comparison();
        if (!isOp(']')) throw new SyntaxError('an index is not closed');
        take();
        node = { kind: 'index', of: node, at: of };
        continue;
      }
      if (isOp('(')) {
        take();
        const args = [];
        if (!isOp(')')) {
          for (;;) {
            args.push(comparison());
            if (isOp(',')) {
              take();
              continue;
            }
            break;
          }
        }
        expect(')');
        node = { kind: 'call', callee: node, args };
        continue;
      }
      return node;
    }
  }

  function expect(text) {
    if (!isOp(text)) throw new SyntaxError(`expected ${JSON.stringify(text)}`);
    take();
  }

  function multiplicative() {
    let left = primary();
    while (isOp('*') || isOp('/')) {
      const op = take().value;
      left = { kind: 'bin', op, left, right: primary() };
    }
    return left;
  }

  function additive() {
    let left = multiplicative();
    while (isOp('+') || isOp('-')) {
      const op = take().value;
      left = { kind: 'bin', op, left, right: multiplicative() };
    }
    return left;
  }

  function comparison() {
    let left = additive();
    while (peek() && peek().kind === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().value)) {
      const op = take().value;
      left = { kind: 'cmp', op, left, right: additive() };
    }
    return left;
  }

  function conjunction() {
    let left = comparison();
    while (isWord('and')) {
      take();
      left = { kind: 'logic', op: 'and', left, right: comparison() };
    }
    return left;
  }

  function disjunction() {
    let left = conjunction();
    while (isWord('or')) {
      take();
      left = { kind: 'logic', op: 'or', left, right: conjunction() };
    }
    return left;
  }

  const ast = disjunction();
  if (at !== tokens.length) throw new SyntaxError(`trailing ${JSON.stringify(tokens[at].text)} after an expression`);
  return ast;
}

/** The lines of a function body, comments removed, blanks dropped, each parsed into a statement. */
function statements(lines) {
  let at = 0;

  // The condition of an `if` or `while`: everything between the keyword and `then`, or the whole line.
  const condOf = (line, from) => {
    const thenAt = line.tokens.findIndex((t, i) => i >= from && t.kind === 'id' && t.value.toLowerCase() === 'then');
    if (thenAt >= 0) return expression(line.tokens.slice(from, thenAt));
    if (line.head === 'if') throw new SyntaxError(`no then in ${JSON.stringify(line.text)}`);
    return expression(line.tokens.slice(from));
  };

  // Statements up to (and not past) one of `stops`. A block never consumes its own terminator, because
  // `else` and `else if` share one `end if` with the `if` they belong to.
  const block = (stops) => {
    const out = [];
    while (at < lines.length) {
      const line = lines[at];
      if (stops.includes(line.head)) return { body: out, stop: line.head };
      at++;
      out.push(statement(line));
    }
    if (stops.length === 0) return { body: out, stop: null };
    throw new SyntaxError('a block was never closed with end if or end while');
  };

  // `if`, the `else if` chain under it, and the one `end if` that closes the whole chain. Only the
  // outermost `if` consumes it; a nested one returns before it, so an `else if` is a chain and not a
  // second block.
  const ifChain = (line, from, consumeEnd) => {
    const node = { kind: 'if', cond: condOf(line, from), body: null, alt: null };
    const first = block(['end if', 'else']);
    node.body = first.body;
    if (first.stop === 'else') {
      const elseLine = lines[at];
      const rest = elseLine.tokens.slice(1);
      at++;
      if (rest.length > 0 && rest[0].kind === 'id' && rest[0].value.toLowerCase() === 'if') {
        node.alt = [ifChain(elseLine, 2, false)];
      } else {
        node.alt = block(['end if']).body;
      }
    }
    if (consumeEnd) {
      if (at >= lines.length || lines[at].head !== 'end if') {
        throw new SyntaxError('a block was never closed with end if');
      }
      at++;
    }
    return node;
  };

  const statement = (line) => {
    const { head, tokens, text } = line;
    if (head === 'if') {
      const thenAt = tokens.findIndex((t) => t.kind === 'id' && t.value.toLowerCase() === 'then');
      if (thenAt < 0) throw new SyntaxError(`no then in ${JSON.stringify(text)}`);
      const rest = tokens.slice(thenAt + 1);
      if (rest.length === 0) return ifChain(line, 1, true);
      // A single-line `if ... then x = ...` or `then return ...`: one statement, and no `end if`.
      return {
        kind: 'if',
        cond: expression(tokens.slice(1, thenAt)),
        body: [statement({ text, tokens: rest, head: rest[0].value.toLowerCase() })],
        alt: null,
      };
    }
    if (head === 'while') {
      const node = { kind: 'while', cond: condOf(line, 1), body: null };
      const loop = block(['end while']);
      node.body = loop.body;
      at++;
      return node;
    }
    // `for each x in list` - the walk every array in this tree is read with. The list is evaluated once,
    // as BrightScript does, and only an roArray is walked: anything else is the Type Mismatch the box throws.
    if (head === 'for') {
      if (!(tokens[1] && tokens[1].kind === 'id' && tokens[1].value.toLowerCase() === 'each')) {
        throw new SyntaxError(`unsupported statement: ${JSON.stringify(text)}`);
      }
      const name = tokens[2];
      const of = tokens[3];
      if (!name || name.kind !== 'id' || !of || of.kind !== 'id' || of.value.toLowerCase() !== 'in') {
        throw new SyntaxError(`a for each does not read "for each <name> in <list>"`);
      }
      const node = { kind: 'foreach', name: name.value, list: expression(tokens.slice(4)), body: null };
      const loop = block(['end for']);
      node.body = loop.body;
      at++;
      return node;
    }
    if (head === 'return') return { kind: 'return', of: expression(tokens.slice(1)) };
    if (tokens[1] && tokens[1].kind === 'op' && tokens[1].value === '=') {
      return { kind: 'assign', name: tokens[0].value, of: expression(tokens.slice(2)) };
    }
    throw new SyntaxError(`unsupported statement: ${JSON.stringify(text)}`);
  };

  const top = block([]);
  if (at < lines.length) throw new SyntaxError(`unsupported statement: ${JSON.stringify(lines[at].text)}`);
  return top.body;
}

function typeName(value) {
  if (value === INVALID) return 'Invalid';
  // A device catch's `message` is an roString, and on the box `type()` of one answers "roString" while
  // `type()` of a literal answers "String" - which is why util.brs's `textOf()` tests for both. The shim
  // used to answer "String" for either, so a branch that reads the reason was never executed here.
  if (typeof value === 'string') return 'String';
  if (value && value.constructor && value.constructor.name === 'BrsString') return 'roString';
  if (typeof value === 'boolean') return 'Boolean';
  if (typeof value === 'number') return Number.isInteger(value) ? 'Integer' : 'Float';
  if (Array.isArray(value)) return 'roArray';
  return 'roAssociativeArray';
}

/** The name a test gives an object that stands for an `roString`: `new BrsString(s)`. */
export class BrsString {
  constructor(text) {
    this.text = String(text);
  }

  Trim() {
    return this.text.trim();
  }

  ToStr() {
    return this.text;
  }

  ToString() {
    return this.text;
  }
}

/**
 * An array the source can index, count and push. BrightScript's roArray is 0-based for `arr[i]` and
 * answers `Count()` for its length; a plain JavaScript array is that, and `member()` gives it the two
 * methods. Marked so a value a test hands in from outside is never mistaken for one.
 */
function arrayOf() {
  return [];
}

function mismatch(op, left, right) {
  return new TypeError(`Type Mismatch. Operator "${op}" can't be applied to "${typeName(left)}" and "${typeName(right)}"`);
}

function compare(op, left, right) {
  if (op === '=') return left === INVALID || right === INVALID ? left === right : left === right;
  if (op === '<>') return !(left === INVALID || right === INVALID ? left === right : left === right);
  if (left === INVALID || right === INVALID) throw mismatch(op, left, right);
  switch (op) {
    case '<': return left < right;
    case '>': return left > right;
    case '<=': return left <= right;
    case '>=': return left >= right;
    default: throw new SyntaxError(`unsupported comparison ${op}`);
  }
}

export function evaluate(node, scope, functions) {
  switch (node.kind) {
    case 'num':
    case 'str':
    case 'bool':
      return node.value;
    case 'invalid':
      return INVALID;
    case 'var':
      if (Object.prototype.hasOwnProperty.call(scope, node.name)) return scope[node.name];
      // A loaded function is callable by name, which is how one guard calls the next.
      if (Object.prototype.hasOwnProperty.call(functions, node.name)) return functions[node.name];
      throw new ReferenceError(`${node.name} is not set`);
    case 'neg':
      return -evaluate(node.of, scope, functions);
    case 'not':
      return !evaluate(node.of, scope, functions);
    case 'type':
      return typeName(evaluate(node.of, scope, functions));
    case 'bin': {
      const left = evaluate(node.left, scope, functions);
      const right = evaluate(node.right, scope, functions);
      if (node.op === '+') return left + right;
      if (node.op === '-') return left - right;
      if (node.op === '*') return left * right;
      return left / right;
    }
    case 'cmp':
      return compare(node.op, evaluate(node.left, scope, functions), evaluate(node.right, scope, functions));
    case 'logic': {
      // Both sides are evaluated, which is what the guards here were written to survive: the
      // comparisons they join answer rather than throw when either side is invalid.
      const left = evaluate(node.left, scope, functions);
      const right = evaluate(node.right, scope, functions);
      return node.op === 'and' ? Boolean(left && right) : Boolean(left || right);
    }
    case 'member':
      return member(evaluate(node.of, scope, functions), node.name);
    case 'index': {
      // `obj[name]`, which is how fieldOf() reads a key it has already tested for. An absent key of an
      // associative array answers invalid on the device, and it answers the same here.
      const base = evaluate(node.of, scope, functions);
      const key = evaluate(node.at, scope, functions);
      if (base === INVALID) throw mismatch('[]', base, key);
      // An roArray is 0-based, and an index past its end is a Type Mismatch on the box rather than an
      // absent key - the fault a walk over `widths` would hit, so it is thrown, not answered invalid.
      if (Array.isArray(base)) {
        if (!Number.isInteger(key) || key < 0 || key >= base.length) {
          throw new TypeError(`index ${JSON.stringify(key)} is outside an roArray of ${base.length}`);
        }
        return base[key];
      }
      return Object.prototype.hasOwnProperty.call(base, key) ? base[key] : INVALID;
    }
    case 'array':
      return arrayOf();
    case 'call': {
      const fn = evaluate(node.callee, scope, functions);
      if (typeof fn !== 'function') throw new ReferenceError(`${shown(node.callee)}() is not one of the functions loaded here`);
      return fn(...node.args.map((arg) => evaluate(arg, scope, functions)));
    }
    default:
      throw new SyntaxError(`unsupported expression node ${node.kind}`);
  }
}

/** How a member call reads in a failure, without dumping the object it was read off. */
function shown(node) {
  if (node.kind === 'var') return node.name;
  if (node.kind === 'member') return `${shown(node.of)}.${node.name}`;
  return `(${node.kind})`;
}

// A BrightScript string's own methods, reached through the dot the source writes. They are the handful the
// address functions use; anything else is refused rather than answered undefined.
const STRING_METHODS = {
  trim: (s) => s.trim(),
  lcase: (s) => s.toLowerCase(),
  ucase: (s) => s.toUpperCase(),
  replace: (s, from, to) => s.split(from).join(to),
  tostr: (s) => s,
  len: (s) => s.length,
  left: (s, n) => s.slice(0, n),
  right: (s, n) => s.slice(s.length - n),
  mid: (s, start, count) => (count === undefined ? s.slice(start - 1) : s.substr(start - 1, count)),
};

/** A member of a value: a string's own method, a number's ToStr(), or a method of the object a test handed in. */
function member(base, name) {
  const lower = String(name).toLowerCase();
  // An associative array's own members a case reads by name: the two `fieldOf()` asks for. Anything else is
  // refused rather than answered undefined, so a shape this file has not met fails a case.
  if (base && typeof base === 'object' && !Array.isArray(base) && !(base instanceof BrsString)) {
    if (lower === 'doessexist' || lower === 'doessxist') throw new ReferenceError(`a misspelt member ${name}()`);
    if (lower === 'doesexist') return (key) => Object.prototype.hasOwnProperty.call(base, key) && base[key] != null;
    if (lower === 'count') return () => Object.keys(base).length;
    if (lower === 'lookup') return (key) => (Object.prototype.hasOwnProperty.call(base, key) ? base[key] : INVALID);
  }
  if (typeof base === 'string') {
    const fn = STRING_METHODS[lower];
    if (!fn) throw new ReferenceError(`a string has no method ${name}()`);
    return (...args) => fn(base, ...args);
  }
  if (base instanceof BrsString) {
    const fn = base[name];
    if (typeof fn !== 'function') throw new ReferenceError(`an roString has no method ${name}()`);
    return (...args) => fn.apply(base, args);
  }
  if (typeof base === 'number') {
    if (lower !== 'tostr') throw new ReferenceError(`a number has no method ${name}()`);
    return () => String(base);
  }
  // An roArray's own members: the count and the push that builds it. Anything else is refused, so a
  // method this file has not met fails a case loudly instead of answering nothing.
  if (Array.isArray(base)) {
    if (lower === 'count') return () => base.length;
    if (lower === 'push') return (...values) => values.forEach((value) => base.push(value));
    throw new ReferenceError(`an roArray has no method ${name}()`);
  }
  if (base && typeof base === 'object' && typeof base[name] === 'function') return base[name].bind(base);
  throw new TypeError(`a member of ${typeName(base)} cannot be read: ${name}`);
}

function run(body, params, args, functions) {
  const scope = {};
  params.forEach((name, i) => {
    scope[name] = i < args.length ? args[i] : INVALID;
  });
  const done = each(body, scope, functions);
  return done.value;
}

/** Statements in order, stopping at the first `return`; `{ done, value }`. */
function each(body, scope, functions) {
  for (const statement of body) {
    if (statement.kind === 'assign') {
      scope[statement.name] = evaluate(statement.of, scope, functions);
      continue;
    }
    if (statement.kind === 'return') return { done: true, value: evaluate(statement.of, scope, functions) };
    if (statement.kind === 'if') {
      const branch = evaluate(statement.cond, scope, functions) ? statement.body : statement.alt;
      if (!branch) continue;
      const inner = each(branch, scope, functions);
      if (inner.done) return inner;
      continue;
    }
    if (statement.kind === 'while') {
      // A guard, so a BrightScript loop that never ends here fails the case instead of the suite.
      for (let i = 0; i < 100000; i++) {
        if (!evaluate(statement.cond, scope, functions)) break;
        const inner = each(statement.body, scope, functions);
        if (inner.done) return inner;
        if (i === 99999) throw new Error('a while loop ran 100000 times without ending');
      }
      continue;
    }
    if (statement.kind === 'foreach') {
      const list = evaluate(statement.list, scope, functions);
      if (!Array.isArray(list)) {
        throw new TypeError(`Type Mismatch. for each can't walk a "${typeName(list)}"; an roArray is what it reads`);
      }
      // The body is re-read for every item so an assignment inside it lands in the same scope, as it does
      // on the box, and the loop is a copy of the list rather than a walk over it.
      for (const item of [...list]) {
        scope[statement.name] = item;
        const inner = each(statement.body, scope, functions);
        if (inner.done) return inner;
      }
      continue;
    }
    throw new SyntaxError(`unsupported statement node ${statement.kind}`);
  }
  return { done: false, value: INVALID };
}

/**
 * The named functions of one `.brs` file, callable from JavaScript. `invalid` crosses the boundary as
 * `null`, which is the only place this file's value model shows.
 *
 * `extra` is what the file is not: the builtins a scope would otherwise supply, such as `CreateObject`,
 * and the two string functions every BrightScript scope carries (`Len`, `Left`, `Mid`, `Instr`, `LCase`).
 * A source may be a string or an array of them, because `api.brs` asks `preset.brs` for its answers and a
 * function can only call what was loaded beside it.
 */
export function loadFunctions(source, names, extra = {}) {
  const clean = stripComments(Array.isArray(source) ? source.join('\n') : source);
  const found = {};
  for (const name of names) {
    const at = clean.search(new RegExp(`^function ${name}\\(`, 'm'));
    if (at < 0) throw new Error(`no function ${name}() in the source`);
    const end = clean.indexOf('\nend function', at);
    if (end < 0) throw new Error(`function ${name}() has no end function`);
    const head = clean.slice(at, clean.indexOf('\n', at));
    const params = (head.match(/\(([^)]*)\)/) || [, ''])[1]
      .split(',')
      .map((part) => part.trim().split(/\s+as\s+/i)[0].trim())
      .filter((part) => part !== '');
    const lines = clean
      .slice(clean.indexOf('\n', at) + 1, end)
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .map((line) => ({
        text: line,
        tokens: tokenize(line),
        head: /^end\s+if$/i.test(line) ? 'end if'
          : /^end\s+while$/i.test(line) ? 'end while'
            : /^end\s+for$/i.test(line) ? 'end for'
              : line.split(/\s+/)[0].toLowerCase(),
      }))
      .filter((line) => line.tokens.length > 0);
    found[name] = { body: statements(lines), params };
  }
  const functions = { ...SCOPE_BUILTINS, ...extra };
  for (const [name, { body, params }] of Object.entries(found)) {
    functions[name] = (...args) => run(body, params, args, functions);
  }
  return functions;
}

// The two things a BrightScript scope gives a script without a CreateObject: the string functions the
// address code reads text with, and nothing else. A name outside this table is an error, not a stub.
//
// `Len` is the string function it is on the box, and only that: handed an roArray it throws the platform's
// Type Mismatch, which is the build 51 guide's fault (`Len(widths)` where `widths.Count()` belonged). The
// old body coerced whatever it was given with `String(s)`, so an array answered its join length and the
// harness could not see the error a television showed.
const SCOPE_BUILTINS = {
  Len: (s) => {
    if (typeof s !== 'string') {
      throw new TypeError(`Type Mismatch. Len() can't be applied to "${typeName(s)}"; a string is what it reads`);
    }
    return s.length;
  },
  Left: (s, n) => String(s).slice(0, n),
  Right: (s, n) => String(s).slice(String(s).length - n),
  Mid: (s, start, count) => (count === undefined
    ? String(s).slice(start - 1)
    : String(s).substr(start - 1, count)),
  Instr: (start, haystack, needle) => {
    const at = String(haystack).indexOf(String(needle), start - 1);
    return at < 0 ? 0 : at + 1;
  },
  LCase: (s) => String(s).toLowerCase(),
  UCase: (s) => String(s).toUpperCase(),
  Int: (n) => Math.trunc(Number(n)),
  Val: (s) => {
    const m = /^\s*[-+]?\d*\.?\d+/.exec(String(s));
    return m ? Number(m[0]) : 0;
  },
};
