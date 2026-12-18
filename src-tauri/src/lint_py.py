# Excalibur error checker for Python. Run as: python3 -I -c <this script> <file>
# Prints one line:  __EXDIAG__[{...}, ...]
import ast, sys, json, builtins, re

path = sys.argv[1]
try:
    src = open(path, encoding="utf-8").read()
except Exception:
    print("__EXDIAG__[]"); sys.exit(0)
lines = src.split("\n")
out = []


def col(line_no, off):
    if line_no is None or off is None:
        return None
    try:
        raw = lines[line_no - 1].encode("utf-8")
        return len(raw[:off].decode("utf-8", "ignore")) + 1
    except Exception:
        return off + 1


def add(node, sev, msg, code=None, unnecessary=False):
    out.append(dict(
        line=node.lineno, col=col(node.lineno, node.col_offset),
        endLine=getattr(node, "end_lineno", None), endCol=col(getattr(node, "end_lineno", None), getattr(node, "end_col_offset", None)),
        severity=sev, message=msg, source="python", code=code, unnecessary=unnecessary))


def finish():
    print("__EXDIAG__" + json.dumps(out))
    sys.exit(0)


# ---------------------------------------------------------------- syntax
try:
    tree = ast.parse(src, path)
    compile(tree, path, "exec")  # also catches 'return' outside function, 'break' outside loop, ...
except SyntaxError as e:
    ln = e.lineno or 1
    off = e.offset or 1
    endln = getattr(e, "end_lineno", None) or ln
    endoff = getattr(e, "end_offset", None)
    if endln == ln and endoff is not None and endoff <= off:
        endoff = None
    out.append(dict(line=ln, col=off, endLine=endln, endCol=endoff, severity="error", message=e.msg or "invalid syntax",
                    source="python", code=type(e).__name__, unnecessary=False))
    finish()
except Exception:
    finish()

# ---------------------------------------------------------------- scopes + names
FUNCS = (ast.FunctionDef, ast.AsyncFunctionDef)
star = any(isinstance(n, ast.ImportFrom) and any(a.name == "*" for a in n.names) for n in ast.walk(tree))
dynamic = bool(re.search(r"\bglobals\s*\(\s*\)|\bexec\s*\(|\bsetattr\s*\(\s*sys\.modules|\blocals\s*\(\s*\)\s*\[|\bvars\s*\(\s*\)", src))
BUILTINS = set(dir(builtins)) | {"WindowsError", "__file__", "__name__", "__doc__", "__spec__", "__package__", "__loader__",
                                 "__builtins__", "__path__", "__annotations__", "__debug__"}
bind_count = {}          # union over the whole file, used by the argument checks below
all_bound = set()


ALL_SCOPES = []


class Scope:
    def __init__(self, kind, parent, node=None):
        ALL_SCOPES.append(self)
        self.kind, self.parent, self.node = kind, parent, node
        self.binds = {}          # name -> [(line, col)]
        self.globals, self.nonlocals = set(), set()
        self.params = set()
        self.types = {}          # name -> inferred type (only when bound once)
        self.assigns = {}        # name -> Name nodes (for unused-variable warnings)


module = Scope("module", None)
loads = []                       # (Name node, scope, in_loop, deferred)


def target_scope(scope, walrus=False):
    s = scope
    while walrus and s.kind == "comp":
        s = s.parent
    return s


def bind(scope, name, node, walrus=False):
    s = target_scope(scope, walrus)
    if name in s.globals:
        s = module
    elif name in s.nonlocals:
        p = s.parent
        while p is not None and (p.kind == "class" or name not in p.binds):
            p = p.parent
        s = p or s
    pos = (getattr(node, "lineno", 0), getattr(node, "col_offset", 0))
    s.binds.setdefault(name, []).append(pos)
    bind_count[name] = bind_count.get(name, 0) + 1
    all_bound.add(name)
    return s


def bind_args(scope, a):
    for x in list(a.posonlyargs) + list(a.args) + list(a.kwonlyargs):
        scope.binds.setdefault(x.arg, []).append((0, 0)); scope.params.add(x.arg); bind_count[x.arg] = bind_count.get(x.arg, 0) + 1; all_bound.add(x.arg)
    for x in (a.vararg, a.kwarg):
        if x:
            scope.binds.setdefault(x.arg, []).append((0, 0)); scope.params.add(x.arg); bind_count[x.arg] = bind_count.get(x.arg, 0) + 1; all_bound.add(x.arg)


def infer(node, scope):
    """A tiny type guess for expressions: 'int', 'str', 'float', ... or None."""
    if isinstance(node, ast.Constant):
        return type(node.value).__name__ if node.value is not None and not isinstance(node.value, bool) else ("bool" if isinstance(node.value, bool) else None)
    if isinstance(node, ast.JoinedStr):
        return "str"
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and bind_count.get(node.func.id, 0) == 0:
        return {"int": "int", "float": "float", "str": "str", "input": "str", "len": "int", "bool": "bool", "repr": "str", "round": "int", "list": "list", "dict": "dict", "set": "set", "tuple": "tuple"}.get(node.func.id)
    if isinstance(node, ast.List): return "list"
    if isinstance(node, ast.Dict): return "dict"
    if isinstance(node, ast.Name):
        s = scope
        while s is not None:
            if node.id in s.binds:
                return s.types.get(node.id)
            s = s.parent
    return None


def visit(node, scope, in_loop=False, deferred=False, walrus=False):
    t = type(node)
    if t in (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda):
        if t is not ast.Lambda:
            for d in node.decorator_list: visit(d, scope, in_loop, deferred)
            if node.returns: visit(node.returns, scope, in_loop, deferred)
            bind(scope, node.name, node)
        a = node.args
        for d in a.defaults + [x for x in a.kw_defaults if x is not None]: visit(d, scope, in_loop, deferred)
        for x in list(a.posonlyargs) + list(a.args) + list(a.kwonlyargs) + [a.vararg, a.kwarg]:
            if x is not None and x.annotation is not None: visit(x.annotation, scope, in_loop, deferred)
        fs = Scope("function" if t is not ast.Lambda else "lambda", scope, node)
        bind_args(fs, a)
        for ch in ([node.body] if t is ast.Lambda else node.body):
            visit(ch, fs, False, True)
        node._scope = fs
        return
    if t is ast.ClassDef:
        for d in node.decorator_list + node.bases + [k.value for k in node.keywords]: visit(d, scope, in_loop, deferred)
        bind(scope, node.name, node)
        cs = Scope("class", scope, node)
        for ch in node.body: visit(ch, cs, in_loop, deferred)
        return
    if t in (ast.ListComp, ast.SetComp, ast.GeneratorExp, ast.DictComp):
        cs = Scope("comp", scope, node)
        for i, g in enumerate(node.generators):
            visit(g.iter, scope if i == 0 else cs, in_loop, deferred)
            visit(g.target, cs, in_loop, deferred)
            for c in g.ifs: visit(c, cs, in_loop, deferred)
        for ch in ([node.key, node.value] if t is ast.DictComp else [node.elt]): visit(ch, cs, in_loop, deferred)
        return
    if t is ast.Name:
        if isinstance(node.ctx, ast.Load):
            loads.append((node, scope, in_loop, deferred))
        else:
            s = bind(scope, node.id, node, walrus)
            s.assigns.setdefault(node.id, []).append(node)
        return
    if t is ast.NamedExpr:
        visit(node.value, scope, in_loop, deferred)
        visit(node.target, scope, in_loop, deferred, True)
        return
    if t is ast.AugAssign:
        visit(node.value, scope, in_loop, deferred)
        if isinstance(node.target, ast.Name):
            loads.append((node.target, scope, True, deferred))   # x += 1 reads x first
        visit(node.target, scope, in_loop, deferred)
        return
    if t is ast.Assign:
        visit(node.value, scope, in_loop, deferred)
        for tg in node.targets: visit(tg, scope, in_loop, deferred)
        if len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            nm = node.targets[0].id
            ty = infer(node.value, scope)
            s = target_scope(scope)
            s.types[nm] = ty if (nm not in s.types or s.types[nm] == ty) else None
        return
    if t is ast.Global:
        scope.globals.update(node.names); [all_bound.add(n) for n in node.names]; return
    if t is ast.Nonlocal:
        scope.nonlocals.update(node.names); return
    if t in (ast.Import, ast.ImportFrom):
        for a in node.names:
            if a.name == "*": continue
            bind(scope, ((a.asname or a.name).split(".")[0]) if t is ast.Import else (a.asname or a.name), node)
        return
    if t is ast.ExceptHandler:
        if node.type: visit(node.type, scope, in_loop, deferred)
        if node.name: bind(scope, node.name, node)
        for ch in node.body: visit(ch, scope, in_loop, deferred)
        return
    nm = type(node).__name__
    if nm in ("MatchAs", "MatchStar") and getattr(node, "name", None): bind(scope, node.name, node)
    if nm == "MatchMapping" and getattr(node, "rest", None): bind(scope, node.rest, node)
    if nm in ("TypeVar", "ParamSpec", "TypeVarTuple"): bind(scope, node.name, node)
    loop = in_loop or t in (ast.For, ast.AsyncFor, ast.While)
    for ch in ast.iter_child_nodes(node):
        visit(ch, scope, loop, deferred)


for _n in tree.body:
    visit(_n, module)


def lookup(name, scope):
    s, first = scope, True
    while s is not None:
        if (first or s.kind != "class") and name in s.binds:
            return s
        first = False
        s = s.parent
    return None


def scope_at(node):
    best = module
    for sc in ALL_SCOPES:
        n = sc.node
        if sc.kind in ("function", "lambda", "comp") and n is not None and n.lineno <= node.lineno <= getattr(n, "end_lineno", n.lineno):
            if best is module or n.lineno >= best.node.lineno:
                best = sc
    return best


def candidates_for(name, scope):
    """Names that could have been meant here (scope-aware, so strings and other functions' locals never leak in),
    plus where the same name does exist: a different function's local, which is the classic NameError."""
    seen, cands, s, first = set(), [], scope, True
    while s is not None:
        if first or s.kind != "class":
            for n in s.binds:
                if n not in seen:
                    seen.add(n)
                    kind = "param" if n in s.params else "variable"
                    if s.node is not None and False: pass
                    cands.append(dict(name=n, kind=kind, ty=s.types.get(n)))
        first = False
        s = s.parent
    for n in BUILTINS:
        if n not in seen and not n.startswith("_"):
            cands.append(dict(name=n, kind="builtin"))
    elsewhere = []
    for sc in ALL_SCOPES:
        if sc is scope or sc.kind not in ("function", "lambda") or name not in sc.binds:
            continue
        anc, inside = scope, False
        while anc is not None:
            if anc is sc: inside = True
            anc = anc.parent
        if inside: continue
        fn = getattr(sc.node, "name", None)
        elsewhere.append(dict(func=fn, line=getattr(sc.node, "lineno", 0), ty=sc.types.get(name), param=name in sc.params))
    return cands, elsewhere[:3]


used_names = set()   # (id(scope), name) read somewhere
for node, scope, in_loop, deferred in loads:
    found = lookup(node.id, scope)
    if found is not None:
        used_names.add((id(found), node.id))
    if node.id in BUILTINS and found is None:
        continue
    if (node.id == "__class__" and scope.kind == "function") or (node.id.startswith("__") and node.id.endswith("__")):
        continue
    if found is None:
        if not star and not dynamic:
            add(node, "error", "\u201c%s\u201d is not defined" % node.id, "undefined-name")
            out[-1]["cands"], out[-1]["elsewhere"] = candidates_for(node.id, scope)
        continue
    # used before it exists: every assignment is further down the file than this read
    if in_loop or found.kind not in ("module", "function") or node.id in found.globals:
        continue
    if found.kind == "module" and deferred:
        continue
    if found.kind == "function" and found is not scope:
        continue
    pos = (node.lineno, node.col_offset)
    binds = found.binds.get(node.id, [])
    if binds and all(b > pos for b in binds) and node.id not in found.params:
        what = "used before it is defined" if found.kind == "module" else "used before it is assigned"
        add(node, "error", "\u201c%s\u201d is %s \u2014 it only gets a value further down" % (node.id, what), "used-before-assignment")


def collect_scopes(sc, acc):
    acc.append(sc)
    return acc


# unused local variables
def walk_scopes(node, scope_acc):
    for n in ast.walk(node):
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and hasattr(n, "_scope"):
            scope_acc.append(n._scope)


_fs = []
walk_scopes(tree, _fs)
for fs in _fs:
    for name, nodes in fs.assigns.items():
        if name in fs.params or name in fs.globals or name in fs.nonlocals or name.startswith("_"):
            continue
        if (id(fs), name) not in used_names and len(nodes) == len(fs.binds.get(name, [])):
            add(nodes[0], "warning", "\u201c%s\u201d is assigned but never used" % name, "unused-variable", True)

# ---------------------------------------------------------------- things that crash at run time
MATH = {ast.Add: "add", ast.Sub: "subtract", ast.Mult: "multiply", ast.Div: "divide"}
scope_of = {}
for fs in _fs:
    for n in ast.walk(fs.node):
        scope_of.setdefault(id(n), fs)


def edit(node, text_before, text_after):
    return [dict(line=node.lineno, col=col(node.lineno, node.col_offset), endLine=node.lineno, endCol=col(node.lineno, node.col_offset), text=text_before),
            dict(line=node.end_lineno, col=col(node.end_lineno, node.end_col_offset), endLine=node.end_lineno, endCol=col(node.end_lineno, node.end_col_offset), text=text_after)]


for n in ast.walk(tree):
    if isinstance(n, ast.BinOp) and type(n.op) in (ast.Add,):
        sc = scope_of.get(id(n), module)
        l, r = infer(n.left, sc), infer(n.right, sc)
        nums = ("int", "float")
        if (l == "str" and r in nums) or (r == "str" and l in nums):
            bad = n.right if l == "str" else n.left
            out.append(dict(line=n.lineno, col=col(n.lineno, n.col_offset), endLine=n.end_lineno, endCol=col(n.end_lineno, n.end_col_offset),
                            severity="error", source="python", code="type-error", unnecessary=False,
                            message="TypeError: can only join text with text \u2014 the %s is a number, so turn it into text first" % ("right side" if bad is n.right else "left side"),
                            fixes=[dict(title="Convert the number to text with str(...)", edits=edit(bad, "str(", ")"))]))
    if isinstance(n, ast.BinOp) and isinstance(n.op, (ast.Div, ast.FloorDiv, ast.Mod)) and isinstance(n.right, ast.Constant) and n.right.value == 0:
        add(n, "error", "ZeroDivisionError: dividing by zero always fails", "zero-division")
    if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and bind_count.get(n.func.id) == 1:
        ty = infer(n.func, scope_of.get(id(n), module))
        if ty in ("int", "str", "float", "list", "dict", "bool"):
            add(n, "error", "TypeError: \u201c%s\u201d holds a %s, which cannot be called like a function" % (n.func.id, ty), "not-callable")

# code that can never run
for n in ast.walk(tree):
    for field in ("body", "orelse", "finalbody"):
        stmts = getattr(n, field, None)
        if isinstance(stmts, list):
            for i, st in enumerate(stmts[:-1]):
                if isinstance(st, (ast.Return, ast.Raise, ast.Break, ast.Continue)):
                    nxt = stmts[i + 1]
                    add(nxt, "warning", "Unreachable code \u2014 the statement above always leaves this block first", "unreachable", True)
                    break

# ---------------------------------------------------------------- unused imports
used = {n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load)}
for n in ast.walk(tree):  # names used only inside string annotations / __all__
    if isinstance(n, ast.Constant) and isinstance(n.value, str) and len(n.value) < 120:
        used.update(re.findall(r"[A-Za-z_]\w*", n.value))
in_try = set()
for n in ast.walk(tree):
    if isinstance(n, ast.Try):
        for x in ast.walk(n):
            if isinstance(x, (ast.Import, ast.ImportFrom)): in_try.add(id(x))
if not star and not path.endswith("__init__.py"):
    for n in ast.walk(tree):
        if isinstance(n, (ast.Import, ast.ImportFrom)) and id(n) not in in_try:
            if isinstance(n, ast.ImportFrom) and n.module == "__future__":
                continue
            for a in n.names:
                b = (a.asname or a.name).split(".")[0] if isinstance(n, ast.Import) else (a.asname or a.name)
                if b not in used:
                    add(a if hasattr(a, "lineno") else n, "warning", "“%s” is not accessed" % b, "unused-import", True)

# ---------------------------------------------------------------- call arguments
defs, classes = {}, {}
for n in ast.walk(tree):
    if isinstance(n, FUNCS): defs.setdefault(n.name, []).append(n)
    elif isinstance(n, ast.ClassDef): classes.setdefault(n.name, []).append(n)


def plural(n, w):
    return "%d %s%s" % (n, w, "" if n == 1 else "s")


def check_call(call, fdef, skip_first):
    a = fdef.args
    pos = list(a.posonlyargs) + list(a.args)
    if skip_first: pos = pos[1:]
    nreq = max(0, len(pos) - len(a.defaults))
    kwonly = [k.arg for k in a.kwonlyargs]
    kw_required = [k.arg for k, d in zip(a.kwonlyargs, a.kw_defaults) if d is None]
    if any(isinstance(x, ast.Starred) for x in call.args) or any(k.arg is None for k in call.keywords):
        return
    npos = len(call.args)
    if npos > len(pos) and not a.vararg:
        add(call.args[len(pos)], "error", "Expected %s, but got %d" % (plural(len(pos), "positional argument"), npos), "too-many-args")
        return
    allpos = list(a.posonlyargs) + list(a.args)
    names = [x.arg for x in allpos if x not in a.posonlyargs and not (skip_first and x is allpos[0])]
    given = set()
    for k in call.keywords:
        if k.arg in names or k.arg in kwonly:
            if k.arg in [p.arg for p in pos[:npos]]:
                add(k, "error", "Multiple values for argument “%s”" % k.arg, "multiple-values")
            given.add(k.arg)
        elif not a.kwarg:
            add(k, "error", "No parameter named “%s”" % k.arg, "unknown-keyword")
    missing = [p.arg for i, p in enumerate(pos[:nreq]) if i >= npos and p.arg not in given]
    missing += [k for k in kw_required if k not in given]
    if missing:
        add(call, "error", "Argument missing for parameter%s %s" % ("s" if len(missing) > 1 else "", ", ".join("“%s”" % m for m in missing)), "missing-arg")
        out[-1]["cands"] = candidates_for("", scope_at(call))[0]
        # a missing value that is some other function's local: remember where it lives
        here, srcs = scope_at(call), []
        for m in missing:
            for sc in ALL_SCOPES:
                if sc.kind != "function" or sc is here or sc.node is fdef or m not in sc.binds or m in sc.params:
                    continue
                srcs.append(dict(name=m, func=sc.node.name, line=sc.node.lineno, ty=sc.types.get(m), param=False))
                break
        out[-1]["elsewhere"] = srcs


def plain(f):
    return not f.decorator_list


for n in ast.walk(tree):
    if not (isinstance(n, ast.Call) and isinstance(n.func, ast.Name)):
        continue
    name = n.func.id
    if bind_count.get(name) != 1:
        continue
    if name in defs and len(defs[name]) == 1 and plain(defs[name][0]):
        check_call(n, defs[name][0], False)
    elif name in classes and len(classes[name]) == 1:
        c = classes[name][0]
        if c.decorator_list or c.keywords:
            continue
        inits = [m for m in c.body if isinstance(m, FUNCS) and m.name == "__init__"]
        if len(inits) == 1 and plain(inits[0]):
            check_call(n, inits[0], True)
        elif not inits and not c.bases and not any(isinstance(m, FUNCS) and m.name == "__new__" for m in c.body):
            if n.args or n.keywords:
                if not any(isinstance(x, ast.Starred) for x in n.args) and not any(k.arg is None for k in n.keywords):
                    add(n, "error", "Expected 0 positional arguments", "too-many-args")

for c in [x for x in ast.walk(tree) if isinstance(x, ast.ClassDef)]:
    methods = {}
    for m in c.body:
        if isinstance(m, FUNCS): methods.setdefault(m.name, []).append(m)
    for m in c.body:
        if not (isinstance(m, FUNCS) and plain(m) and m.args.args and m.args.args[0].arg == "self"):
            continue
        for n in ast.walk(m):
            if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and isinstance(n.func.value, ast.Name) \
                    and n.func.value.id == "self" and n.func.attr in methods and len(methods[n.func.attr]) == 1:
                t = methods[n.func.attr][0]
                if plain(t) and t.args.args and t.args.args[0].arg == "self":
                    check_call(n, t, True)

finish()
