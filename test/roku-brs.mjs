// A tiny BrightScript evaluator, for the handful of lines a numeric guard is written in.
//
// Nothing in `npm test` runs the Roku channel: `test/roku-client.test.js` reads `roku/source/*.brs` as
// text, and a text match cannot tell a guard from a guard-shaped comment. The tick's fault was a
// comparison against a Video field that answers `invalid` before the node has a stream, so what has to
// be executed is the arithmetic that decides it - and that arithmetic is three small functions and no
// SceneGraph at all.
//
// The subset is deliberately narrow, and it throws on anything else rather than skipping it: `if ... then
// return x`, `if ... then` blocks with `end if`, `return`, `x = expr`, `or`, `and`, `not`, the six
// comparison operators, `+ - * /`, parentheses, numbers, strings, `invalid`, `true`, `false`, `type()`
// and calls to the functions loaded here. A rewrite into anything wider fails the test loudly, which is
// what keeps this from quietly proving nothing.
//
// Two BrightScript rules are modelled because the fault was one of them:
//   - `invalid = 0` and `invalid = invalid` are comparisons, not errors;
//   - `<`, `>`, `<=` and `>=` against `invalid` throw the platform's Type Mismatch, which is the
//     exception a tick caught and printed once a second.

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
    if ('=<>+-*/(),'.includes(c)) {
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

  function primary() {
    const token = take();
    if (!token) throw new SyntaxError('expression ended early');
    if (token.kind === 'num') return { kind: 'num', value: token.value };
    if (token.kind === 'str') return { kind: 'str', value: token.value };
    if (token.kind === 'id') {
      const word = token.value.toLowerCase();
      if (word === 'invalid') return { kind: 'invalid' };
      if (word === 'true') return { kind: 'bool', value: true };
      if (word === 'false') return { kind: 'bool', value: false };
      if (word === 'not') return { kind: 'not', of: primary() };
      if (word === 'type') {
        expect('(');
        const of = comparison();
        expect(')');
        return { kind: 'type', of };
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
        return { kind: 'call', name: token.value, args };
      }
      return { kind: 'var', name: token.value };
    }
    if (token.kind === 'op' && token.value === '(') {
      const inner = comparison();
      expect(')');
      return inner;
    }
    if (token.kind === 'op' && token.value === '-') return { kind: 'neg', of: primary() };
    throw new SyntaxError(`unexpected ${JSON.stringify(token.text)} in an expression`);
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
  const block = (stopAt) => {
    const out = [];
    while (at < lines.length) {
      const { head, tokens, text } = lines[at];
      if (head === 'end if') {
        at++;
        return out;
      }
      if (head === 'else' || head === 'elseif') throw new SyntaxError(`unsupported statement: ${text}`);
      at++;
      if (head === 'if') {
        const thenAt = tokens.findIndex((t) => t.kind === 'id' && t.value.toLowerCase() === 'then');
        if (thenAt < 0) throw new SyntaxError(`no then in ${JSON.stringify(text)}`);
        const cond = expression(tokens.slice(1, thenAt));
        const rest = tokens.slice(thenAt + 1);
        if (rest.length > 0) {
          if (!(rest[0].kind === 'id' && rest[0].value.toLowerCase() === 'return')) {
            throw new SyntaxError(`unsupported single-line if: ${JSON.stringify(text)}`);
          }
          out.push({ kind: 'if', cond, body: [{ kind: 'return', of: expression(rest.slice(1)) }] });
          continue;
        }
        out.push({ kind: 'if', cond, body: block('end if') });
        continue;
      }
      if (head === 'return') {
        out.push({ kind: 'return', of: expression(tokens.slice(1)) });
        continue;
      }
      if (tokens[1] && tokens[1].kind === 'op' && tokens[1].value === '=') {
        out.push({ kind: 'assign', name: tokens[0].value, of: expression(tokens.slice(2)) });
        continue;
      }
      throw new SyntaxError(`unsupported statement: ${JSON.stringify(text)}`);
    }
    if (stopAt === null) return out;
    throw new SyntaxError('a block was never closed with end if');
  };
  return block(null);
}

function typeName(value) {
  if (value === INVALID) return 'Invalid';
  if (typeof value === 'string') return 'String';
  if (typeof value === 'boolean') return 'Boolean';
  if (typeof value === 'number') return Number.isInteger(value) ? 'Integer' : 'Float';
  return 'roAssociativeArray';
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
      if (!Object.prototype.hasOwnProperty.call(scope, node.name)) throw new ReferenceError(`${node.name} is not set`);
      return scope[node.name];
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
    case 'call': {
      const fn = functions[node.name];
      if (!fn) throw new ReferenceError(`${node.name}() is not one of the functions loaded here`);
      return fn(...node.args.map((arg) => evaluate(arg, scope, functions)));
    }
    default:
      throw new SyntaxError(`unsupported expression node ${node.kind}`);
  }
}

function run(body, params, args, functions) {
  const scope = {};
  params.forEach((name, i) => {
    scope[name] = i < args.length ? args[i] : INVALID;
  });
  for (const statement of body) {
    if (statement.kind === 'assign') {
      scope[statement.name] = evaluate(statement.of, scope, functions);
      continue;
    }
    if (statement.kind === 'if') {
      if (evaluate(statement.cond, scope, functions)) return finish(statement.body, scope, functions);
      continue;
    }
    if (statement.kind === 'return') return evaluate(statement.of, scope, functions);
  }
  return INVALID;
}

function finish(body, scope, functions) {
  for (const statement of body) {
    if (statement.kind === 'return') return evaluate(statement.of, scope, functions);
    if (statement.kind === 'assign') {
      scope[statement.name] = evaluate(statement.of, scope, functions);
      continue;
    }
    if (statement.kind === 'if' && evaluate(statement.cond, scope, functions)) return finish(statement.body, scope, functions);
  }
  return INVALID;
}

/**
 * The named functions of one `.brs` file, callable from JavaScript. `invalid` crosses the boundary as
 * `null`, which is the only place this file's value model shows.
 */
export function loadFunctions(source, names) {
  const clean = stripComments(source);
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
        head: /^end\s+if$/i.test(line) ? 'end if' : line.split(/\s+/)[0].toLowerCase(),
      }))
      .filter((line) => line.tokens.length > 0);
    found[name] = { body: statements(lines), params };
  }
  const functions = {};
  for (const [name, { body, params }] of Object.entries(found)) {
    functions[name] = (...args) => run(body, params, args, functions);
  }
  return functions;
}
