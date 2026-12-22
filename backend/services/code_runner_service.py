import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any, Dict, List, Optional


def _run_python_code(
    code: str,
    sample_test_cases: Optional[List[Dict[str, Any]]] = None,
    custom_input: Optional[str] = None,
    timeout_sec: float = 4.0,
) -> Dict[str, Any]:
    cases: List[Dict[str, Any]] = []
    if custom_input and custom_input.strip():
        cases = [{"raw_input": custom_input.strip()}]
    elif sample_test_cases:
        cases = sample_test_cases[:5]

    harness = """
import json, sys, traceback
from typing import *

USER_CODE = sys.stdin.read()
ns = {}
try:
    exec(compile(USER_CODE, "<interview_solution>", "exec"), ns)
except Exception:
    print(json.dumps({"executed": False, "error": traceback.format_exc(), "results": []}))
    sys.exit(0)

cases = json.loads(sys.argv[1]) if len(sys.argv) > 1 else []
results = []

sol_cls = ns.get("Solution")
if sol_cls is not None and cases:
    inst = sol_cls()
    methods = [m for m in dir(inst) if not m.startswith("_") and callable(getattr(inst, m))]
    method_name = cases[0].get("method_name") if cases[0].get("method_name") in methods else (methods[0] if methods else None)
    if method_name:
        fn = getattr(inst, method_name)
        for idx, tc in enumerate(cases):
            raw = tc.get("raw_input", "")
            args = []
            for line in str(raw).splitlines():
                line = line.strip()
                if not line:
                    continue
                try:
                    args.append(json.loads(line))
                except Exception:
                    args.append(line)
            try:
                out = fn(*args) if args else fn()
                results.append({"case": idx + 1, "input": raw, "output": repr(out), "error": None, "status": "RAN"})
            except Exception:
                results.append({"case": idx + 1, "input": raw, "output": None, "error": traceback.format_exc(limit=3), "status": "RUNTIME_ERROR"})
        print(json.dumps({"executed": True, "error": None, "results": results}))
        sys.exit(0)

print(json.dumps({"executed": True, "error": None, "results": results}))
"""
    t0 = time.perf_counter()
    with tempfile.TemporaryDirectory() as tmpdir:
        runner_path = os.path.join(tmpdir, "runner.py")
        with open(runner_path, "w", encoding="utf-8") as f:
            f.write(harness)
        try:
            proc = subprocess.run(
                [sys.executable, runner_path, json.dumps(cases)],
                input=code,
                text=True,
                capture_output=True,
                timeout=timeout_sec,
            )
            elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
            stdout = (proc.stdout or "")[:16000]
            stderr = (proc.stderr or "")[:8000]
            try:
                parsed = json.loads(stdout.strip().splitlines()[-1]) if stdout.strip() else {}
            except Exception:
                parsed = {"executed": proc.returncode == 0, "error": stderr or None, "results": []}
            return {
                "supported": True,
                "language": "Python",
                "executed": bool(parsed.get("executed", proc.returncode == 0)),
                "runtime_ms": elapsed_ms,
                "stdout": stdout if not parsed else "",
                "stderr": parsed.get("error") or stderr or None,
                "results": parsed.get("results", []),
            }
        except subprocess.TimeoutExpired:
            return {
                "supported": True,
                "language": "Python",
                "executed": False,
                "runtime_ms": round(timeout_sec * 1000, 1),
                "stdout": "",
                "stderr": f"Time Limit Exceeded ({timeout_sec}s)",
                "results": [],
            }


def _java_literal_from_json(val: Any, java_type: str) -> str:
    jt = (java_type or "").strip()
    if jt == "int[]":
        arr = val if isinstance(val, list) else []
        return "new int[]{" + ", ".join(str(int(x)) for x in arr) + "}"
    if jt == "long[]":
        arr = val if isinstance(val, list) else []
        return "new long[]{" + ", ".join(f"{int(x)}L" for x in arr) + "}"
    if jt == "String[]":
        arr = val if isinstance(val, list) else []
        return "new String[]{" + ", ".join(json.dumps(str(x)) for x in arr) + "}"
    if jt == "int[][]":
        arr = val if isinstance(val, list) else []
        inner = ", ".join("{" + ", ".join(str(int(y)) for y in row) + "}" for row in arr)
        return f"new int[][]{{{inner}}}"
    if jt == "String":
        return json.dumps(str(val))
    if jt == "boolean":
        return "true" if val else "false"
    if jt == "long":
        return f"{int(val)}L"
    if jt == "double":
        return str(float(val))
    if jt == "int":
        return str(int(val))
    return json.dumps(val)


def _run_java_code(
    code: str,
    sample_test_cases: Optional[List[Dict[str, Any]]] = None,
    custom_input: Optional[str] = None,
    timeout_sec: float = 8.0,
) -> Dict[str, Any]:
    if not shutil.which("javac") or not shutil.which("java"):
        return {
            "supported": False,
            "language": "Java",
            "executed": False,
            "stderr": "Java compiler (javac) is not available in this environment.",
            "results": [],
        }

    cases: List[Dict[str, Any]] = []
    if custom_input and custom_input.strip():
        cases = [{"raw_input": custom_input.strip()}]
    elif sample_test_cases:
        cases = sample_test_cases[:5]

    has_main = bool(re.search(r"public\s+static\s+void\s+main\s*\(", code))
    t0 = time.perf_counter()

    with tempfile.TemporaryDirectory() as tmpdir:
        # Remove 'public ' from 'public class Solution' if we put Driver in Main.java
        sol_code = re.sub(r"\bpublic\s+class\s+Solution\b", "class Solution", code)
        if not has_main:
            # Parse first public method in Solution
            sig_match = re.search(
                r"public\s+([\w<>\[\]]+)\s+(\w+)\s*\(([^)]*)\)",
                sol_code,
            )
            harness_calls = []
            if sig_match and cases:
                ret_type = sig_match.group(1)
                method_name = sig_match.group(2)
                raw_params = [p.strip() for p in sig_match.group(3).split(",") if p.strip()]
                param_types = [" ".join(p.split()[:-1]) for p in raw_params]

                for idx, tc in enumerate(cases):
                    lines = [ln.strip() for ln in str(tc.get("raw_input", "")).splitlines() if ln.strip()]
                    arg_exprs = []
                    can_call = len(lines) == len(param_types)
                    if can_call:
                        try:
                            for ln, pt in zip(lines, param_types):
                                parsed_val = json.loads(ln)
                                arg_exprs.append(_java_literal_from_json(parsed_val, pt))
                        except Exception:
                            can_call = False
                    if can_call:
                        call_expr = f"sol.{method_name}({', '.join(arg_exprs)})"
                        if ret_type == "void":
                            harness_calls.append(f'{call_expr}; System.out.println("CASE_{idx + 1}:void");')
                        elif ret_type.endswith("[]"):
                            harness_calls.append(f'System.out.println("CASE_{idx + 1}:" + Arrays.toString({call_expr}));')
                        else:
                            harness_calls.append(f'System.out.println("CASE_{idx + 1}:" + String.valueOf({call_expr}));')

            driver = (
                "import java.util.*;\n\n"
                + sol_code
                + "\n\npublic class Main {\n"
                + "    public static void main(String[] args) {\n"
                + "        Solution sol = new Solution();\n"
                + ("        " + "\n        ".join(harness_calls) if harness_calls else '        System.out.println("COMPILED_OK");')
                + "\n    }\n}\n"
            )
            main_path = os.path.join(tmpdir, "Main.java")
            with open(main_path, "w", encoding="utf-8") as f:
                f.write(driver)
            compile_target = "Main.java"
            run_class = "Main"
        else:
            cls_match = re.search(r"public\s+class\s+(\w+)", code)
            cls_name = cls_match.group(1) if cls_match else "Solution"
            file_path = os.path.join(tmpdir, f"{cls_name}.java")
            with open(file_path, "w", encoding="utf-8") as f:
                f.write(code)
            compile_target = f"{cls_name}.java"
            run_class = cls_name

        try:
            comp = subprocess.run(
                ["javac", compile_target],
                cwd=tmpdir,
                text=True,
                capture_output=True,
                timeout=timeout_sec,
            )
            if comp.returncode != 0:
                return {
                    "supported": True,
                    "language": "Java",
                    "executed": False,
                    "runtime_ms": round((time.perf_counter() - t0) * 1000, 1),
                    "stdout": "",
                    "stderr": (comp.stderr or comp.stdout or "Compilation failed")[:8000],
                    "results": [],
                }

            run_proc = subprocess.run(
                ["java", run_class],
                cwd=tmpdir,
                input=custom_input or "",
                text=True,
                capture_output=True,
                timeout=4.0,
            )
            elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
            stdout = (run_proc.stdout or "")[:16000]
            stderr = (run_proc.stderr or "")[:8000] or None

            results = []
            for idx, tc in enumerate(cases):
                prefix = f"CASE_{idx + 1}:"
                for line in stdout.splitlines():
                    if line.startswith(prefix):
                        results.append({
                            "case": idx + 1,
                            "input": tc.get("raw_input", ""),
                            "output": line[len(prefix):],
                            "error": None,
                            "status": "RAN",
                        })

            return {
                "supported": True,
                "language": "Java",
                "executed": run_proc.returncode == 0,
                "runtime_ms": elapsed_ms,
                "stdout": "" if results else stdout,
                "stderr": stderr,
                "results": results,
            }
        except subprocess.TimeoutExpired:
            return {
                "supported": True,
                "language": "Java",
                "executed": False,
                "runtime_ms": round((time.perf_counter() - t0) * 1000, 1),
                "stdout": "",
                "stderr": "Time Limit Exceeded",
                "results": [],
            }


def _run_cpp_code(
    code: str,
    custom_input: Optional[str] = None,
    timeout_sec: float = 8.0,
) -> Dict[str, Any]:
    if not shutil.which("g++"):
        return {
            "supported": False,
            "language": "C++",
            "executed": False,
            "stderr": "g++ compiler is not available in this environment.",
            "results": [],
        }

    has_main = bool(re.search(r"\bint\s+main\s*\(", code))
    full_code = code if has_main else (
        "#include <bits/stdc++.h>\nusing namespace std;\n"
        + code
        + '\nint main() { cout << "COMPILED_OK" << endl; return 0; }\n'
    )
    t0 = time.perf_counter()
    with tempfile.TemporaryDirectory() as tmpdir:
        src = os.path.join(tmpdir, "solution.cpp")
        exe = os.path.join(tmpdir, "solution")
        with open(src, "w", encoding="utf-8") as f:
            f.write(full_code)
        try:
            comp = subprocess.run(["g++", "-std=c++17", "-O2", src, "-o", exe], text=True, capture_output=True, timeout=timeout_sec)
            if comp.returncode != 0:
                return {
                    "supported": True,
                    "language": "C++",
                    "executed": False,
                    "runtime_ms": round((time.perf_counter() - t0) * 1000, 1),
                    "stdout": "",
                    "stderr": (comp.stderr or "Compilation failed")[:8000],
                    "results": [],
                }
            run_proc = subprocess.run([exe], input=custom_input or "", text=True, capture_output=True, timeout=4.0)
            return {
                "supported": True,
                "language": "C++",
                "executed": run_proc.returncode == 0,
                "runtime_ms": round((time.perf_counter() - t0) * 1000, 1),
                "stdout": (run_proc.stdout or "")[:16000],
                "stderr": (run_proc.stderr or "")[:8000] or None,
                "results": [],
            }
        except subprocess.TimeoutExpired:
            return {"supported": True, "language": "C++", "executed": False, "stderr": "Time Limit Exceeded", "results": []}


def execute_interview_code(
    language: str,
    code: str,
    sample_test_cases: Optional[List[Dict[str, Any]]] = None,
    custom_input: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Executes candidate code safely in an isolated temporary directory with timeout.
    Supports Python, Java, C++, and JavaScript.
    """
    lang = (language or "Python").strip().lower()
    if not (code or "").strip():
        return {"supported": True, "executed": False, "stderr": "No code submitted.", "results": []}

    if lang in ("python", "python3"):
        return _run_python_code(code, sample_test_cases=sample_test_cases, custom_input=custom_input)

    if lang == "java":
        return _run_java_code(code, sample_test_cases=sample_test_cases, custom_input=custom_input)

    if lang in ("c++", "cpp"):
        return _run_cpp_code(code, custom_input=custom_input)

    if lang in ("javascript", "js") and shutil.which("node"):
        t0 = time.perf_counter()
        with tempfile.TemporaryDirectory() as tmpdir:
            js_path = os.path.join(tmpdir, "solution.js")
            with open(js_path, "w", encoding="utf-8") as f:
                f.write(code)
            try:
                proc = subprocess.run(["node", js_path], input=custom_input or "", text=True, capture_output=True, timeout=4.0)
                return {
                    "supported": True,
                    "language": "JavaScript",
                    "executed": proc.returncode == 0,
                    "runtime_ms": round((time.perf_counter() - t0) * 1000, 1),
                    "stdout": (proc.stdout or "")[:16000],
                    "stderr": (proc.stderr or "")[:8000] or None,
                    "results": [],
                }
            except subprocess.TimeoutExpired:
                return {"supported": True, "language": "JavaScript", "executed": False, "stderr": "Time Limit Exceeded (4.0s)", "results": []}

    return {
        "supported": False,
        "language": language,
        "executed": False,
        "stderr": f"Runtime for {language} is not available in this environment.",
        "results": [],
    }
